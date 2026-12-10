import ExpoModulesCore

/// The task parser's kernel (`kernel.c`) for JavaScript. Each function takes
/// the kernel's memory, then byte offsets into it, as the WebAssembly build's
/// exports take offsets into theirs (`../index.ts`). The functions run on the
/// JavaScript thread: a whole parse is a few milliseconds.
public class TaskParserKernelModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TaskParserKernel")

    Function("pack") { (memory: Uint8Array, weight: Int, packed: Int, rows: Int, cols: Int) in
      task_parser_pack(
        bytes(memory, weight), bytes(memory, packed), Int32(rows), Int32(cols))
    }

    Function("linear") {
      (
        memory: Uint8Array, x: Int, n: Int, packed: Int, rows: Int, cols: Int,
        gelu: Bool, out: Int
      ) in
      task_parser_linear(
        floats(memory, x), Int32(n), bytes(memory, packed), Int32(rows),
        Int32(cols), gelu, floats(memory, out))
    }

    Function("attention") {
      (memory: Uint8Array, qkv: Int, n: Int, dim: Int, heads: Int, out: Int) in
      task_parser_attention(
        floats(memory, qkv), Int32(n), Int32(dim), Int32(heads), floats(memory, out))
    }

    Function("layerNorm") {
      (
        memory: Uint8Array, x: Int, n: Int, dim: Int, gain: Int, bias: Int,
        epsilon: Double, residual: Int
      ) in
      // Offset 0 is below the kernel's heap, so it means no residual.
      task_parser_layer_norm(
        floats(memory, x), Int32(n), Int32(dim), floats(memory, gain),
        floats(memory, bias), Float(epsilon),
        residual == 0 ? nil : UnsafePointer(floats(memory, residual)))
    }
  }
}

private func floats(_ memory: Uint8Array, _ offset: Int) -> UnsafeMutablePointer<Float> {
  memory.rawPointer.advanced(by: offset).assumingMemoryBound(to: Float.self)
}

private func bytes(_ memory: Uint8Array, _ offset: Int) -> UnsafeMutablePointer<Int8> {
  memory.rawPointer.advanced(by: offset).assumingMemoryBound(to: Int8.self)
}
