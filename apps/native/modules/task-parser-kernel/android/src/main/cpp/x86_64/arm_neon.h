// The NEON that kernel.c uses, for the emulator. The dot product takes one
// operand of 0 to 126, as kernel.c's activations are, so no sum of two
// products overflows int16.
#pragma once
#include <smmintrin.h>
#include <stdint.h>

typedef float float32x4_t __attribute__((vector_size(16)));
typedef int8_t int8x8_t __attribute__((vector_size(8)));
typedef int8_t int8x16_t __attribute__((vector_size(16)));
typedef int16_t int16x8_t __attribute__((vector_size(16)));
typedef int32_t int32x4_t __attribute__((vector_size(16)));
typedef uint32_t uint32x4_t __attribute__((vector_size(16)));

#define NEON static inline __attribute__((always_inline))

NEON uint32x4_t vcltq_f32(float32x4_t a, float32x4_t b) {
  return (uint32x4_t)(a < b);
}

NEON float32x4_t vbslq_f32(uint32x4_t mask, float32x4_t a, float32x4_t b) {
  return (float32x4_t)((mask & (uint32x4_t)a) | (~mask & (uint32x4_t)b));
}

NEON int8x8_t vget_low_s8(int8x16_t a) {
  return __builtin_shufflevector(a, a, 0, 1, 2, 3, 4, 5, 6, 7);
}

NEON int16x8_t vmull_s8(int8x8_t a, int8x8_t b) {
  return __builtin_convertvector(a, int16x8_t) *
         __builtin_convertvector(b, int16x8_t);
}

NEON int16x8_t vmull_high_s8(int8x16_t a, int8x16_t b) {
  return vmull_s8(
      __builtin_shufflevector(a, a, 8, 9, 10, 11, 12, 13, 14, 15),
      __builtin_shufflevector(b, b, 8, 9, 10, 11, 12, 13, 14, 15));
}

NEON int32x4_t vpaddlq_s16(int16x8_t a) {
  return (int32x4_t)_mm_madd_epi16((__m128i)a, _mm_set1_epi16(1));
}

NEON int32x4_t vpaddq_s32(int32x4_t a, int32x4_t b) {
  return (int32x4_t)_mm_hadd_epi32((__m128i)a, (__m128i)b);
}

NEON int32x4_t vdotq_s32(int32x4_t sum, int8x16_t weights, int8x16_t levels) {
  __m128i pairs = _mm_maddubs_epi16((__m128i)levels, (__m128i)weights);
  return sum + (int32x4_t)_mm_madd_epi16(pairs, _mm_set1_epi16(1));
}
