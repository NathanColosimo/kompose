import type { EncoderKernel } from "@kompose/task-parser/model/network";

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
  return {
    attention(qkv, n, dim, heads) {
      const out = new Float32Array(n * dim);
      native.attention(qkv, n, dim, heads, out);
      return out;
    },
    linear(weight, bias, gelu = false) {
      const { rows, scales } = weight;
      // Copied out of the weight file, so the file can be freed.
      const data = weight.data.slice();
      weight.data = new Int8Array(0);
      return (x, n) => {
        const out = new Float32Array(n * rows);
        native.linear(x, n, data, scales, bias, gelu, out);
        return out;
      };
    },
    norm(gain, bias, epsilon) {
      return (x, n) => {
        const out = new Float32Array(x.length);
        native.layerNorm(x, n, gain, bias, epsilon, out);
        return out;
      };
    },
  };
}
