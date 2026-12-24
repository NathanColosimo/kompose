// The task parser's kernel for Android: the same kernel.c as iOS and the web,
// and its functions for TaskParserKernelModule.kt.
#include <jni.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <sys/auxv.h>

#if defined(__x86_64__)
// The emulator's CPU has no NEON. kernel.c asks for it by name, so this file
// alone is told it has it, and gets x86_64/arm_neon.h.
#define __aarch64__ 1
#endif
#include "../../../../../../../../packages/task-parser/src/model/kernel.c"

/** kernel.c looks for the int8 dot product only on Apple's chips. */
__attribute__((constructor)) static void choose_dot_product(void) {
#if defined(__x86_64__)
  chosen_tiles = tiles_sdot;
#else
  if (getauxval(AT_HWCAP) & HWCAP_ASIMDDP) {
    chosen_tiles = tiles_sdot;
  }
#endif
}

#define KERNEL(name)                                                           \
  JNIEXPORT void JNICALL                                                       \
      Java_com_nathancolosimo_kompose_taskparser_Kernel_##name

static void *at(JNIEnv *env, jobject memory, jint offset) {
  return (char *)(*env)->GetDirectBufferAddress(env, memory) + offset;
}

KERNEL(pack)
(JNIEnv *env, jobject self, jobject memory, jint weight, jint packed, jint rows,
 jint cols) {
  task_parser_pack(at(env, memory, weight), at(env, memory, packed), rows, cols);
}

KERNEL(linear)
(JNIEnv *env, jobject self, jobject memory, jint x, jint n, jint packed,
 jint rows, jint cols, jboolean gelu, jint out) {
  task_parser_linear(at(env, memory, x), n, at(env, memory, packed), rows, cols,
                     gelu, at(env, memory, out));
}

KERNEL(attention)
(JNIEnv *env, jobject self, jobject memory, jint qkv, jint n, jint dim,
 jint heads, jint out) {
  task_parser_attention(at(env, memory, qkv), n, dim, heads,
                        at(env, memory, out));
}

KERNEL(layerNorm)
(JNIEnv *env, jobject self, jobject memory, jint x, jint n, jint dim, jint gain,
 jint bias, jfloat epsilon, jint residual) {
  // Offset 0 is below the kernel's heap, so it means no residual.
  task_parser_layer_norm(at(env, memory, x), n, dim, at(env, memory, gain),
                         at(env, memory, bias), epsilon,
                         residual ? at(env, memory, residual) : NULL);
}
