#include "kernel.h"

#include <math.h>
#include <stdlib.h>
#include <string.h>

// The WebAssembly kernel multiplies and adds in separate float32 steps, and
// sums in four SIMD lanes. Matching it bit for bit needs the same steps in
// the same order, so the compiler must not fuse a multiply and an add into
// one, and the lane loops below are written out.
#pragma STDC FP_CONTRACT OFF

/** (a + b) + (c + d), the order the WebAssembly kernel folds four lanes in. */
static float fold(const float lanes[4]) {
  return (lanes[0] + lanes[1]) + (lanes[2] + lanes[3]);
}

/** exp(x) as 2^i · 2^f with a degree-5 polynomial for 2^f. */
static float exponential(float x) {
  float t = fmaxf(fminf(x, 88.0f), -87.0f) * 1.4426950408889634f;
  float whole = floorf(t);
  float f = t - whole;
  uint32_t bits = (uint32_t)((int32_t)whole + 127) << 23;
  float power;
  memcpy(&power, &bits, sizeof power);
  return (1.0f +
          f * (0.6931471805599453f +
               f * (0.2402265f +
                    f * (0.05550411f +
                         f * (0.009618129f + f * 0.001333355f))))) *
         power;
}

/** x · Φ(x), erf by Abramowitz and Stegun 7.1.26. */
static float gelu_exact(float v) {
  float z = fabsf(v) * 0.7071067811865476f;
  float t = 1.0f / (1.0f + 0.3275911f * z);
  float erf = 1.0f -
              (t * (0.254829592f +
                    t * (-0.284496736f +
                         t * (1.421413741f +
                              t * (-1.453152027f + t * 1.061405429f))))) *
                  exponential(-(z * z));
  // erf takes the sign bit of v, even when rounding left it just below zero.
  uint32_t erf_bits;
  uint32_t v_bits;
  memcpy(&erf_bits, &erf, sizeof erf);
  memcpy(&v_bits, &v, sizeof v);
  erf_bits |= v_bits & 0x80000000u;
  memcpy(&erf, &erf_bits, sizeof erf);
  return (0.5f * v) * (1.0f + erf);
}

void task_parser_linear(const float *x, int32_t n, const int8_t *weight,
                        const float *scales, const float *bias, int32_t rows,
                        int32_t cols, bool gelu, float *out) {
  int8_t *quantized = malloc((size_t)n * cols);
  float *steps = malloc(sizeof(float) * n);
  float *mids = malloc(sizeof(float) * n);
  for (int32_t t = 0; t < n; t += 1) {
    const float *row = x + (size_t)t * cols;
    float min = row[0];
    float max = row[0];
    for (int32_t c = 1; c < cols; c += 1) {
      min = fminf(min, row[c]);
      max = fmaxf(max, row[c]);
    }
    float half = (max - min) * 0.5f;
    float mid = (max + min) * 0.5f;
    float inverse = half > 0.0f ? 63.0f / half : 0.0f;
    steps[t] = half / 63.0f;
    mids[t] = mid;
    int8_t *q = quantized + (size_t)t * cols;
    for (int32_t c = 0; c < cols; c += 1) {
      q[c] = (int8_t)rintf((row[c] - mid) * inverse);
    }
  }
  for (int32_t r = 0; r < rows; r += 1) {
    const int8_t *w = weight + (size_t)r * cols;
    int32_t row_sum = 0;
    for (int32_t c = 0; c < cols; c += 1) {
      row_sum += w[c];
    }
    for (int32_t t = 0; t < n; t += 1) {
      const int8_t *q = quantized + (size_t)t * cols;
      int32_t sum = 0;
      // A product of ±63 and an int8 fits int16, which lets the compiler
      // multiply 16 pairs per instruction.
      for (int32_t c = 0; c < cols; c += 1) {
        sum += (int16_t)(q[c] * w[c]);
      }
      float value =
          ((float)sum * steps[t] + mids[t] * (float)row_sum) * scales[r] +
          bias[r];
      out[(size_t)t * rows + r] = gelu ? gelu_exact(value) : value;
    }
  }
  free(quantized);
  free(steps);
  free(mids);
}

void task_parser_attention(const float *qkv, int32_t n, int32_t dim,
                           int32_t heads, float *out) {
  int32_t size = dim / heads;
  size_t stride = (size_t)dim * 3;
  float scale = (float)(1.0 / sqrt((double)size));
  // Scores are exponentiated and summed four at a time; the lanes past n
  // hold -1e30, as in the WebAssembly kernel.
  float *scores = malloc(sizeof(float) * ((size_t)n + 4));
  for (int32_t h = 0; h < heads; h += 1) {
    for (int32_t t = 0; t < n; t += 1) {
      const float *q = qkv + t * stride + (size_t)h * size;
      float max = -1e30f;
      for (int32_t j = 0; j < n; j += 1) {
        const float *k = qkv + j * stride + dim + (size_t)h * size;
        float lanes[16] = {0};
        for (int32_t c = 0; c < size; c += 16) {
          for (int32_t lane = 0; lane < 16; lane += 1) {
            lanes[lane] += q[c + lane] * k[c + lane];
          }
        }
        float folded[4];
        for (int32_t lane = 0; lane < 4; lane += 1) {
          folded[lane] = (lanes[lane] + lanes[4 + lane]) +
                         (lanes[8 + lane] + lanes[12 + lane]);
        }
        scores[j] = scale * fold(folded);
        max = fmaxf(max, scores[j]);
      }
      for (int32_t j = n; j < n + 4; j += 1) {
        scores[j] = -1e30f;
      }
      float total = 0.0f;
      for (int32_t j = 0; j < n; j += 4) {
        for (int32_t lane = 0; lane < 4; lane += 1) {
          scores[j + lane] = exponential(scores[j + lane] - max);
        }
        total += fold(scores + j);
      }
      float inverse = 1.0f / total;
      float *o = out + (size_t)t * dim + (size_t)h * size;
      memset(o, 0, sizeof(float) * size);
      for (int32_t j = 0; j < n; j += 1) {
        const float *v = qkv + j * stride + (size_t)dim * 2 + (size_t)h * size;
        for (int32_t c = 0; c < size; c += 1) {
          o[c] += scores[j] * v[c];
        }
      }
      for (int32_t c = 0; c < size; c += 1) {
        o[c] *= inverse;
      }
    }
  }
  free(scores);
}

void task_parser_layer_norm(float *x, int32_t n, int32_t dim,
                            const float *gain, const float *bias,
                            float epsilon, const float *residual) {
  if (residual) {
    for (size_t i = 0; i < (size_t)n * dim; i += 1) {
      x[i] += residual[i];
    }
  }
  for (int32_t t = 0; t < n; t += 1) {
    float *row = x + (size_t)t * dim;
    float lanes[4] = {0};
    for (int32_t c = 0; c < dim; c += 4) {
      for (int32_t lane = 0; lane < 4; lane += 1) {
        lanes[lane] += row[c + lane];
      }
    }
    float mean = fold(lanes) / (float)dim;
    memset(lanes, 0, sizeof lanes);
    for (int32_t c = 0; c < dim; c += 4) {
      for (int32_t lane = 0; lane < 4; lane += 1) {
        float d = row[c + lane] - mean;
        lanes[lane] += d * d;
      }
    }
    float inverse = 1.0f / sqrtf(fold(lanes) / (float)dim + epsilon);
    for (int32_t c = 0; c < dim; c += 1) {
      row[c] = ((row[c] - mean) * inverse) * gain[c] + bias[c];
    }
  }
}
