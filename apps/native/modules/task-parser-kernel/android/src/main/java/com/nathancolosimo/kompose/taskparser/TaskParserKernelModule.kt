package com.nathancolosimo.kompose.taskparser

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.typedarray.Uint8Array
import java.nio.ByteBuffer

/** `kernel.c`'s functions. */
private object Kernel {
  init {
    System.loadLibrary("task-parser-kernel")
  }

  external fun pack(memory: ByteBuffer, weight: Int, packed: Int, rows: Int, cols: Int)

  external fun linear(
    memory: ByteBuffer, x: Int, n: Int, packed: Int, rows: Int, cols: Int, gelu: Boolean, out: Int
  )

  external fun attention(memory: ByteBuffer, qkv: Int, n: Int, dim: Int, heads: Int, out: Int)

  external fun layerNorm(
    memory: ByteBuffer, x: Int, n: Int, dim: Int, gain: Int, bias: Int, epsilon: Float, residual: Int
  )
}

/** The Android twin of ios/TaskParserKernelModule.swift. */
class TaskParserKernelModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TaskParserKernel")

    Function("pack") { memory: Uint8Array, weight: Int, packed: Int, rows: Int, cols: Int ->
      Kernel.pack(memory.toDirectBuffer(), weight, packed, rows, cols)
    }

    Function("linear") {
        memory: Uint8Array, x: Int, n: Int, packed: Int, rows: Int, cols: Int, gelu: Boolean, out: Int ->
      Kernel.linear(memory.toDirectBuffer(), x, n, packed, rows, cols, gelu, out)
    }

    Function("attention") { memory: Uint8Array, qkv: Int, n: Int, dim: Int, heads: Int, out: Int ->
      Kernel.attention(memory.toDirectBuffer(), qkv, n, dim, heads, out)
    }

    Function("layerNorm") {
        memory: Uint8Array, x: Int, n: Int, dim: Int, gain: Int, bias: Int, epsilon: Double, residual: Int ->
      Kernel.layerNorm(memory.toDirectBuffer(), x, n, dim, gain, bias, epsilon.toFloat(), residual)
    }
  }
}
