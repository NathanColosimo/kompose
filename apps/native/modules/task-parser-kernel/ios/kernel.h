/**
 * The task parser's encoder math for the phone, where Hermes has no
 * WebAssembly: the same operations as the WebAssembly kernel
 * (packages/task-parser/scripts/build-kernel.ts), giving the same float32
 * results bit for bit (kernel.parity.test.ts). Arrays are row-major.
 */
#include <stdbool.h>
#include <stdint.h>

/**
 * out[n, rows] = x[n, cols] · weightᵀ + bias for an int8 weight with one
 * scale per row, then exact GELU if `gelu`. Each token's activations are
 * rounded to 7 bits around their midpoint and multiplied as integers.
 */
void task_parser_linear(const float *x, int32_t n, const int8_t *weight,
                        const float *scales, const float *bias, int32_t rows,
                        int32_t cols, bool gelu, float *out);

/**
 * Self-attention over every head: qkv [n, 3·dim] (queries, keys, values) to
 * out [n, dim]. The head size must be a multiple of 16.
 */
void task_parser_attention(const float *qkv, int32_t n, int32_t dim,
                           int32_t heads, float *out);

/**
 * Layer norm of each token of x [n, dim] in place, after adding `residual`
 * [n, dim] to x when it isn't null; dim a multiple of 4.
 */
void task_parser_layer_norm(float *x, int32_t n, int32_t dim,
                            const float *gain, const float *bias,
                            float epsilon, const float *residual);
