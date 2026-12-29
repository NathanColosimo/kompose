// The encoder's math, for the web (compiled to WebAssembly by
// scripts/build-kernel.ts) and the phone (compiled by Xcode into the app's
// TaskParserKernel module). kernel.ts calls it with byte offsets into one
// memory. Only the int8 dot product differs by target, and it sums integers
// exactly, so every build gives the same float32 results bit for bit.
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// Multiplies and adds stay separate float32 steps: a fused multiply-add
// rounds once instead of twice and would give different bits per target.
#pragma STDC FP_CONTRACT OFF

#if defined(__wasm__)
#include <wasm_simd128.h>
#define EXPORT(name) __attribute__((export_name(#name)))
#else
#define EXPORT(name)
#endif

#if defined(__aarch64__)
#include <arm_neon.h>
#endif

#if defined(__APPLE__) && defined(__aarch64__)
#include <sys/sysctl.h>
#endif

#define ROW_TILE 32

// Each token's activations round to 0–126, 63 steps either side of their
// midpoint: a product with an int8 weight fits int16, and an unsigned 7-bit
// operand suits WebAssembly's relaxed dot product.
#define LEVELS 63

// Four float32 lanes: a WebAssembly v128 or a NEON register. Each operation
// rounds each lane exactly as the scalar one would.
typedef int8_t i8x4 __attribute__((vector_size(4)));
typedef float f32x4 __attribute__((vector_size(16)));
typedef int32_t i32x4 __attribute__((vector_size(16)));

static f32x4 load4(const float *p) {
  f32x4 v;
  __builtin_memcpy(&v, p, sizeof v);
  return v;
}

static void store4(float *p, f32x4 v) { __builtin_memcpy(p, &v, sizeof v); }

static f32x4 splat(float x) { return (f32x4){x, x, x, x}; }

/** Lane-wise b < a ? b : a. */
static f32x4 min4(f32x4 a, f32x4 b) {
#if defined(__wasm__)
  return (f32x4)wasm_f32x4_pmin((v128_t)a, (v128_t)b);
#else
  return (f32x4)vbslq_f32(vcltq_f32(b, a), b, a);
#endif
}

/** Lane-wise a < b ? b : a. */
static f32x4 max4(f32x4 a, f32x4 b) {
#if defined(__wasm__)
  return (f32x4)wasm_f32x4_pmax((v128_t)a, (v128_t)b);
#else
  return (f32x4)vbslq_f32(vcltq_f32(a, b), b, a);
#endif
}

/** (a + b) + (c + d), the order every reduction below folds four lanes in. */
static float fold(f32x4 v) { return (v[0] + v[1]) + (v[2] + v[3]); }

/** exp(x) as 2^i · 2^f, with a degree-5 polynomial for 2^f. */
static f32x4 exponential(f32x4 x) {
  f32x4 t = max4(min4(x, splat(88.0f)), splat(-87.0f)) * 1.4426950408889634f;
  f32x4 whole = __builtin_elementwise_floor(t);
  f32x4 f = t - whole;
  // Adding 1.5 · 2²³ puts the integer `whole + 127` in the low mantissa
  // bits; shifting it into the exponent makes 2^whole.
  i32x4 power = (i32x4)(whole + (12582912.0f + 127.0f)) << 23;
  return (1.0f +
          f * (0.6931471805599453f +
               f * (0.2402265f + f * (0.05550411f + f * (0.009618129f +
                                                         f * 0.001333355f))))) *
         (f32x4)power;
}

/** x · Φ(x), with erf from Abramowitz and Stegun 7.1.26. */
static f32x4 gelu(f32x4 v) {
  f32x4 z = __builtin_elementwise_abs(v) * 0.7071067811865476f;
  f32x4 t = 1.0f / (1.0f + 0.3275911f * z);
  f32x4 erf =
      1.0f -
      (t * (0.254829592f + t * (-0.284496736f +
                                t * (1.421413741f + t * (-1.453152027f +
                                                         t * 1.061405429f))))) *
          exponential(-(z * z));
  // erf takes the sign bit of v, even when rounding left it just below zero.
  erf = (f32x4)((i32x4)erf | ((i32x4)v & (int32_t)0x80000000));
  return (0.5f * v) * (1.0f + erf);
}

static int32_t padded(int32_t rows) {
  return (rows + ROW_TILE - 1) / ROW_TILE * ROW_TILE;
}

/**
 * Lay out an int8 weight [rows, cols] for task_parser_linear. For each tile
 * of ROW_TILE rows (as in kernel.ts) and each group of 4 columns, `packed`
 * holds the tile's rows one after another, 4 bytes each: one 16-byte vector
 * is 4 columns of 4 rows, and a dot product of 4 bytes per lane sums each
 * row's part with no horizontal reduction. Float32 scales, int32 row sums and
 * float32 bias follow, one per padded row; the caller writes the scales and
 * bias.
 */
EXPORT(pack)
void task_parser_pack(const int8_t *weight, int8_t *packed, int32_t rows,
                      int32_t cols) {
  int32_t tiled = padded(rows);
  int32_t *row_sums = (int32_t *)(packed + (size_t)tiled * cols) + tiled;
  for (int32_t r = 0; r < tiled; r += 1) {
    int8_t *out =
        packed + (size_t)(r / ROW_TILE) * ROW_TILE * cols + (r % ROW_TILE) * 4;
    i32x4 sums = {0};
    for (int32_t c = 0; c < cols; c += 4) {
      i8x4 group = {0};
      if (r < rows) {
        __builtin_memcpy(&group, weight + (size_t)r * cols + c, sizeof group);
      }
      __builtin_memcpy(out + (size_t)c * ROW_TILE, &group, sizeof group);
      sums += __builtin_convertvector(group, i32x4);
    }
    row_sums[r] = sums[0] + sums[1] + sums[2] + sums[3];
  }
}

typedef int8_t i8x16 __attribute__((vector_size(16)));
typedef uint32_t u32x4 __attribute__((vector_size(16)));
typedef uint8_t u8x4 __attribute__((vector_size(4)));

/** Each i32 lane plus the dot product of that lane's 4 bytes of w and x. */
typedef i32x4 (*Dot4)(i32x4 acc, i8x16 w, i8x16 x);

/**
 * sums0 and sums1 [ROW_TILE] = one tile of packed rows · tokens q0 and q1. Both
 * tokens share each weight load.
 */
static inline __attribute__((always_inline)) void
tile(Dot4 dot, const int8_t *w, const uint8_t *q0, const uint8_t *q1,
     int32_t cols, int32_t *sums0, int32_t *sums1) {
  i32x4 acc0[ROW_TILE / 4] = {0};
  i32x4 acc1[ROW_TILE / 4] = {0};
  for (int32_t c = 0; c < cols; c += 4, w += ROW_TILE * 4) {
    uint32_t group0;
    uint32_t group1;
    __builtin_memcpy(&group0, q0 + c, 4);
    __builtin_memcpy(&group1, q1 + c, 4);
    i8x16 x0 = (i8x16)(u32x4){group0, group0, group0, group0};
    i8x16 x1 = (i8x16)(u32x4){group1, group1, group1, group1};
    for (int i = 0; i < ROW_TILE / 4; i += 1) {
      i8x16 weights;
      __builtin_memcpy(&weights, w + 16 * i, sizeof weights);
      acc0[i] = dot(acc0[i], weights, x0);
      acc1[i] = dot(acc1[i], weights, x1);
    }
  }
  __builtin_memcpy(sums0, acc0, sizeof acc0);
  __builtin_memcpy(sums1, acc1, sizeof acc1);
}

// Specialize the last tile for an odd token count. With the same input
// and output for both lanes, clang eliminates the duplicate dot products.
static inline __attribute__((always_inline)) void
tile_pair(Dot4 dot, const int8_t *w, const uint8_t *q0, const uint8_t *q1,
          int32_t cols, int32_t *sums0, int32_t *sums1) {
  if (q0 == q1) {
    tile(dot, w, q0, q0, cols, sums0, sums0);
  } else {
    tile(dot, w, q0, q1, cols, sums0, sums1);
  }
}

typedef void (*TilePair)(const int8_t *, const uint8_t *, const uint8_t *,
                         int32_t, int32_t *, int32_t *);

#if defined(__wasm_simd128__)

static i32x4 dot4(i32x4 acc, i8x16 w, i8x16 x) {
#if defined(__wasm_relaxed_simd__)
  return (i32x4)wasm_i32x4_relaxed_dot_i8x16_i7x16_add((v128_t)w, (v128_t)x,
                                                       (v128_t)acc);
#else
  // Multiply even and odd bytes as int16 pairs.
  v128_t even = wasm_v128_and((v128_t)x, wasm_i16x8_splat(0xff));
  v128_t odd = wasm_u16x8_shr((v128_t)x, 8);
  return acc + (i32x4)wasm_i32x4_add(
                   wasm_i32x4_dot_i16x8(
                       wasm_i16x8_shr(wasm_i16x8_shl((v128_t)w, 8), 8), even),
                   wasm_i32x4_dot_i16x8(wasm_i16x8_shr((v128_t)w, 8), odd));
#endif
}

static void tiles_simd128(const int8_t *w, const uint8_t *q0, const uint8_t *q1,
                          int32_t cols, int32_t *sums0, int32_t *sums1) {
  tile_pair(dot4, w, q0, q1, cols, sums0, sums1);
}

static TilePair choose_tiles(void) { return tiles_simd128; }

#elif defined(__aarch64__)

/** NEON without a dot product (A12 and older): int16 products, paired. */
static i32x4 dot4_neon(i32x4 acc, i8x16 w, i8x16 x) {
  int16x8_t low =
      vmull_s8(vget_low_s8((int8x16_t)w), vget_low_s8((int8x16_t)x));
  int16x8_t high = vmull_high_s8((int8x16_t)w, (int8x16_t)x);
  return acc + (i32x4)vpaddq_s32(vpaddlq_s16(low), vpaddlq_s16(high));
}

/** NEON's int8 dot product (A13 and later). */
__attribute__((target("dotprod"))) static i32x4 dot4_sdot(i32x4 acc, i8x16 w,
                                                          i8x16 x) {
  return (i32x4)vdotq_s32((int32x4_t)acc, (int8x16_t)w, (int8x16_t)x);
}

static void tiles_neon(const int8_t *w, const uint8_t *q0, const uint8_t *q1,
                       int32_t cols, int32_t *sums0, int32_t *sums1) {
  tile_pair(dot4_neon, w, q0, q1, cols, sums0, sums1);
}

__attribute__((target("dotprod"))) static void
tiles_sdot(const int8_t *w, const uint8_t *q0, const uint8_t *q1, int32_t cols,
           int32_t *sums0, int32_t *sums1) {
  tile_pair(dot4_sdot, w, q0, q1, cols, sums0, sums1);
}

static TilePair choose_tiles(void) {
#if defined(__APPLE__)
  int supported = 0;
  size_t size = sizeof supported;
  if (sysctlbyname("hw.optional.arm.FEAT_DotProd", &supported, &size, 0, 0) ==
          0 &&
      supported) {
    return tiles_sdot;
  }
#endif
  return tiles_neon;
}

#else
#error "kernel.c targets WebAssembly SIMD and arm64"
#endif

/** The fastest tile_pair this CPU runs, chosen on first use. */
static TilePair chosen_tiles;

/**
 * out[0, count) = one tile's sums for a token, with each sum's +63 shift
 * undone by the exact integer row sum, then scaled.
 */
static void dequantize(const int32_t *sums, float step, float mid,
                       const float *scales, const int32_t *row_sums,
                       const float *bias, float *out, int32_t count) {
  float values[ROW_TILE];
  float *target = count == ROW_TILE ? out : values;
  for (int i = 0; i < ROW_TILE; i += 4) {
    i32x4 sum;
    i32x4 row_sum;
    __builtin_memcpy(&sum, sums + i, sizeof sum);
    __builtin_memcpy(&row_sum, row_sums + i, sizeof row_sum);
    f32x4 centered = __builtin_convertvector(sum - LEVELS * row_sum, f32x4);
    f32x4 shift = mid * __builtin_convertvector(row_sum, f32x4);
    f32x4 value =
        (centered * step + shift) * load4(scales + i) + load4(bias + i);
    store4(target + i, value);
  }
  // A tile past the last row leaves those values out.
  for (int32_t i = 0; target == values && i < count; i += 1) {
    out[i] = values[i];
  }
}

/**
 * out[n, rows] = x[n, cols] · weightᵀ + bias, then exact GELU if
 * `apply_gelu`. Each token's activations are rounded to 7 bits around their
 * midpoint and multiplied as integers. Uses n · (cols + 8) bytes after `out`.
 */
EXPORT(linear)
void task_parser_linear(const float *x, int32_t n, const int8_t *packed,
                        int32_t rows, int32_t cols, bool apply_gelu,
                        float *out) {
  if (!chosen_tiles) {
    chosen_tiles = choose_tiles();
  }
  int32_t tiled = padded(rows);
  const float *scales = (const float *)(packed + (size_t)tiled * cols);
  const int32_t *row_sums = (const int32_t *)scales + tiled;
  const float *bias = scales + 2 * tiled;
  uint8_t *quantized = (uint8_t *)(out + (size_t)n * rows);
  float *steps = (float *)(quantized + (size_t)n * cols);
  float *mids = steps + n;

  for (int32_t t = 0; t < n; t += 1) {
    const float *row = x + (size_t)t * cols;
    f32x4 low = load4(row);
    f32x4 high = low;
    for (int32_t c = 4; c < cols; c += 4) {
      f32x4 value = load4(row + c);
      low = min4(low, value);
      high = max4(high, value);
    }
    float min = low[0];
    float max = high[0];
    for (int lane = 1; lane < 4; lane += 1) {
      min = low[lane] < min ? low[lane] : min;
      max = high[lane] > max ? high[lane] : max;
    }
    float half = (max - min) * 0.5f;
    float mid = (max + min) * 0.5f;
    float inverse = half > 0.0f ? (float)LEVELS / half : 0.0f;
    steps[t] = half / (float)LEVELS;
    mids[t] = mid;
    uint8_t *q = quantized + (size_t)t * cols;
    for (int32_t c = 0; c < cols; c += 4) {
      // Adding 1.5 · 2²³ (bits 0x4B400000) rounds to the nearest integer,
      // ties to even, and leaves it in the low mantissa bits.
      i32x4 level = (i32x4)((load4(row + c) - mid) * inverse + 12582912.0f) -
                    (0x4B400000 - LEVELS);
      u8x4 bytes = __builtin_convertvector(level, u8x4);
      __builtin_memcpy(q + c, &bytes, sizeof bytes);
    }
  }

  int32_t sums[2][ROW_TILE];
  for (int32_t r0 = 0; r0 < rows; r0 += ROW_TILE) {
    const int8_t *tile = packed + (size_t)r0 * cols;
    int32_t end = rows - r0 < ROW_TILE ? rows - r0 : ROW_TILE;
    for (int32_t t = 0; t < n; t += 2) {
      // An odd last token pairs with itself.
      int32_t pair = t + 1 < n ? 2 : 1;
      chosen_tiles(tile, quantized + (size_t)t * cols,
                   quantized + (size_t)(t + pair - 1) * cols, cols, sums[0],
                   sums[1]);
      for (int32_t k = 0; k < pair; k += 1) {
        dequantize(sums[k], steps[t + k], mids[t + k], scales + r0,
                   row_sums + r0, bias + r0, out + (size_t)(t + k) * rows + r0,
                   end);
      }
    }
  }
  if (apply_gelu) {
    // The GELU layer's width is a multiple of 4.
    for (size_t i = 0; i < (size_t)n * rows; i += 4) {
      store4(out + i, gelu(load4(out + i)));
    }
  }
}

/**
 * Self-attention over every head: qkv [n, 3·dim] (queries, keys, values) to
 * out [n, dim]. The head size must be a multiple of 16. Uses n + 4 floats
 * after `out`.
 */
EXPORT(attention)
void task_parser_attention(const float *qkv, int32_t n, int32_t dim,
                           int32_t heads, float *out) {
  int32_t size = dim / heads;
  size_t stride = (size_t)dim * 3;
  float scale = (float)(1.0 / __builtin_sqrt((double)size));
  // Scores are exponentiated and summed four at a time. Padding lanes past n
  // with -1e30 makes their contribution negligible even after the -87 clamp.
  float *scores = out + (size_t)n * dim;
  store4(scores + n, splat(-1e30f));
  for (int32_t h = 0; h < heads; h += 1) {
    for (int32_t t = 0; t < n; t += 1) {
      const float *q = qkv + t * stride + (size_t)h * size;
      float max = -1e30f;
      for (int32_t j = 0; j < n; j += 1) {
        const float *k = qkv + j * stride + dim + (size_t)h * size;
        f32x4 acc[4] = {0};
        for (int32_t c = 0; c < size; c += 16) {
          for (int i = 0; i < 4; i += 1) {
            acc[i] += load4(q + c + 4 * i) * load4(k + c + 4 * i);
          }
        }
        scores[j] = scale * fold((acc[0] + acc[1]) + (acc[2] + acc[3]));
        max = scores[j] > max ? scores[j] : max;
      }
      float total = 0.0f;
      for (int32_t j = 0; j < n; j += 4) {
        f32x4 e = exponential(load4(scores + j) - max);
        store4(scores + j, e);
        total += fold(e);
      }
      // Restore the padding the last group overwrote.
      store4(scores + n, splat(-1e30f));
      f32x4 inverse = splat(1.0f / total);
      float *o = out + (size_t)t * dim + (size_t)h * size;
      for (int32_t c = 0; c < size; c += 16) {
        const float *v = qkv + (size_t)dim * 2 + (size_t)h * size + c;
        f32x4 acc[4] = {0};
        for (int32_t j = 0; j < n; j += 1, v += stride) {
          for (int i = 0; i < 4; i += 1) {
            acc[i] += scores[j] * load4(v + 4 * i);
          }
        }
        for (int i = 0; i < 4; i += 1) {
          store4(o + c + 4 * i, acc[i] * inverse);
        }
      }
    }
  }
}

/**
 * Layer norm of each token of x [n, dim] in place, after adding `residual`
 * [n, dim] to x when it isn't null; dim a multiple of 4.
 */
EXPORT(layer_norm)
void task_parser_layer_norm(float *x, int32_t n, int32_t dim, const float *gain,
                            const float *bias, float epsilon,
                            const float *residual) {
  if (residual) {
    for (size_t i = 0; i < (size_t)n * dim; i += 4) {
      store4(x + i, load4(x + i) + load4(residual + i));
    }
  }
  for (int32_t t = 0; t < n; t += 1) {
    float *row = x + (size_t)t * dim;
    f32x4 acc = splat(0.0f);
    for (int32_t c = 0; c < dim; c += 4) {
      acc += load4(row + c);
    }
    f32x4 mean = splat(fold(acc) / (float)dim);
    acc = splat(0.0f);
    for (int32_t c = 0; c < dim; c += 4) {
      f32x4 d = load4(row + c) - mean;
      acc += d * d;
    }
    f32x4 inverse =
        splat(1.0f / __builtin_sqrtf(fold(acc) / (float)dim + epsilon));
    for (int32_t c = 0; c < dim; c += 4) {
      store4(row + c, ((load4(row + c) - mean) * inverse) * load4(gain + c) +
                          load4(bias + c));
    }
  }
}
