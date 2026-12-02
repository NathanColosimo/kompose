import type { EncoderKernel } from "@kompose/task-parser/model/network";
import type { Matrix } from "@kompose/task-parser/model/weights";

/** The functions of `ios/kernel.h`; each fills `out`. */
export interface NativeKernel {
  attention: (
    qkv: Float32Array,
    n: number,
    dim: number,
    heads: number,
    out: Float32Array
  ) => void;
  layerNorm: (
    x: Float32Array,
    n: number,
    gain: Float32Array,
    bias: Float32Array,
    epsilon: number,
    out: Float32Array
  ) => void;
  linear: (
    x: Float32Array,
    n: number,
    weight: Int8Array,
    scales: Float32Array,
    bias: Float32Array,
    gelu: boolean,
    out: Float32Array
  ) => void;
}

/** The task parser's kernel over the native functions. */
export function createKernel(native: NativeKernel): EncoderKernel {
  const biases = new WeakMap<Matrix, Float32Array>();
  return {
    attention(qkv, n, dim, heads) {
      const out = new Float32Array(n * dim);
      native.attention(qkv, n, dim, heads, out);
      return out;
    },
    layerNorm(x, n, gain, bias, epsilon) {
      const out = new Float32Array(x.length);
      native.layerNorm(x, n, gain, bias, epsilon, out);
      return out;
    },
    linear(x, n, weight, gelu = false) {
      const bias = biases.get(weight);
      if (!bias) {
        throw new Error("Weight not placed in the kernel");
      }
      const out = new Float32Array(n * weight.rows);
      native.linear(
        x,
        n,
        weight.data as Int8Array,
        weight.scales as Float32Array,
        bias,
        gelu,
        out
      );
      return out;
    },
    // Copied out of the weight file, so the file can be freed.
    place(weight, bias) {
      weight.data = weight.data.slice();
      biases.set(weight, bias);
    },
  };
}
