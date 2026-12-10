/**
 * kernel.c's functions, for TaskParserKernelModule.swift. They're documented
 * in packages/task-parser/src/model/kernel.c.
 */
#include <stdbool.h>
#include <stdint.h>

void task_parser_pack(const int8_t *weight, int8_t *packed, int32_t rows,
                      int32_t cols);

void task_parser_linear(const float *x, int32_t n, const int8_t *packed,
                        int32_t rows, int32_t cols, bool apply_gelu,
                        float *out);

void task_parser_attention(const float *qkv, int32_t n, int32_t dim,
                           int32_t heads, float *out);

void task_parser_layer_norm(float *x, int32_t n, int32_t dim, const float *gain,
                            const float *bias, float epsilon,
                            const float *residual);
