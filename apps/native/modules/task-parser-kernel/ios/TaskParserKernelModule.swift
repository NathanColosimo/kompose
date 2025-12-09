import ExpoModulesCore

/// The task parser's encoder math (`kernel.h`) for JavaScript, which passes
/// each array and the one to fill, or to normalize in place (`../kernel.ts`).
/// The functions run on the JavaScript thread: a whole parse is a few
/// milliseconds.
public class TaskParserKernelModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TaskParserKernel")

    Function("linear") {
      (
        x: Float32Array, n: Int, weight: Int8Array, scales: Float32Array,
        bias: Float32Array, gelu: Bool, out: Float32Array
      ) in
      let rows = scales.length
      task_parser_linear(
        floats(x), Int32(n), weight.rawPointer.assumingMemoryBound(to: Int8.self),
        floats(scales), floats(bias), Int32(rows), Int32(weight.length / rows),
        gelu, floats(out))
    }

    Function("attention") {
      (qkv: Float32Array, n: Int, dim: Int, heads: Int, out: Float32Array) in
      task_parser_attention(floats(qkv), Int32(n), Int32(dim), Int32(heads), floats(out))
    }

    Function("layerNorm") {
      (
        x: Float32Array, n: Int, gain: Float32Array, bias: Float32Array,
        epsilon: Double, residual: Float32Array?
      ) in
      task_parser_layer_norm(
        floats(x), Int32(n), Int32(gain.length), floats(gain), floats(bias),
        Float(epsilon), residual.map { UnsafePointer(floats($0)) })
    }
  }
}

private func floats(_ array: Float32Array) -> UnsafeMutablePointer<Float> {
  array.rawPointer.assumingMemoryBound(to: Float.self)
}
