import type { EncoderKernel } from "@kompose/task-parser/model/network";

/** The functions of `ios/kernel.h`; each fills `out` or `x`. */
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
    residual: Float32Array | null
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

const PAGE = 65_536;

/**
 * The task parser's kernel over the native functions. Activations sit at
 * byte offsets in one buffer, as in the WebAssembly kernel's memory, and
 * each result goes where that kernel puts it.
 */
export function createKernel(native: NativeKernel): EncoderKernel {
  let memory = new ArrayBuffer(PAGE);
  /** `memory`, grown to hold `end` bytes; offsets survive the copy. */
  const reserve = (end: number) => {
    if (end > memory.byteLength) {
      const grown = new ArrayBuffer(Math.ceil(end / PAGE) * PAGE);
      new Uint8Array(grown).set(new Uint8Array(memory));
      memory = grown;
    }
    return memory;
  };
  const view = (at: number, length: number) =>
    new Float32Array(reserve(at + length * 4), at, length);
  return {
    scratch: 0,
    view,
    attention(at, n, dim, heads) {
      const out = at + n * dim * 3 * 4;
      reserve(out + n * dim * 4);
      native.attention(
        view(at, n * dim * 3),
        n,
        dim,
        heads,
        view(out, n * dim)
      );
      return out;
    },
    linear(weight, bias, gelu = false) {
      const { cols, rows, scales } = weight;
      // Copied out of the weight file, so the file can be freed.
      const data = weight.data.slice();
      weight.data = new Int8Array(0);
      return (at, n) => {
        const out = at + n * cols * 4;
        reserve(out + n * rows * 4);
        native.linear(
          view(at, n * cols),
          n,
          data,
          scales,
          bias,
          gelu,
          view(out, n * rows)
        );
        return out;
      };
    },
    norm(gain, bias, epsilon) {
      return (at, n, residual = 0) => {
        const length = n * gain.length;
        reserve(Math.max(at, residual) + length * 4);
        native.layerNorm(
          view(at, length),
          n,
          gain,
          bias,
          epsilon,
          residual ? view(residual, length) : null
        );
      };
    },
  };
}
