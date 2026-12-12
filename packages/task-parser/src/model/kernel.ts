import { KERNEL_RELAXED_WASM, KERNEL_WASM } from "./kernel-wasm";
import type { Int8Matrix } from "./weights";

/**
 * kernel.c's functions over byte offsets into `memory`: its WebAssembly
 * build's exports, or the phone's native module.
 */
export interface KernelModule {
  attention: (
    qkv: number,
    n: number,
    dim: number,
    heads: number,
    out: number
  ) => void;
  /** The first byte kernel.ts may use. */
  heapBase: number;
  layer_norm: (
    x: number,
    n: number,
    dim: number,
    gain: number,
    bias: number,
    epsilon: number,
    residual: number
  ) => void;
  linear: (
    x: number,
    n: number,
    packed: number,
    rows: number,
    cols: number,
    gelu: boolean,
    out: number
  ) => void;
  memory: { readonly buffer: ArrayBuffer; grow: (pages: number) => unknown };
  pack: (weight: number, packed: number, rows: number, cols: number) => void;
}

const PAGE = 65_536;
// Grow in 1 MiB chunks so packing the layers doesn't resize memory for
// almost every matrix. The native module also doubles on each growth.
const CHUNK = 16 * PAGE;
// kernel.c packs weights in tiles of this many rows.
const ROW_TILE = 32;

function instantiate(base64: string): KernelModule | null {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  if (!WebAssembly.validate(bytes)) {
    return null;
  }
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(bytes));
  // The binary built from kernel.c by scripts/build-kernel.ts.
  const module = exports as unknown as Omit<KernelModule, "heapBase"> & {
    __heap_base: WebAssembly.Global;
  };
  return { ...module, heapBase: module.__heap_base.value as number };
}

/** kernel.c as WebAssembly, with relaxed SIMD's int8 dot product if it runs. */
export function wasmKernel({ relaxed = true } = {}) {
  const module =
    (relaxed ? instantiate(KERNEL_RELAXED_WASM) : null) ??
    instantiate(KERNEL_WASM);
  if (!module) {
    throw new Error("The task parser needs WebAssembly SIMD");
  }
  return module;
}

export class Kernel {
  readonly #module: KernelModule;
  // Persistent weights end here. All operations reuse the space above them.
  #top: number;

  constructor(module: KernelModule = wasmKernel()) {
    this.#module = module;
    this.#top = module.heapBase;
  }

  #reserve(end: number) {
    const { memory } = this.#module;
    const size = memory.buffer.byteLength;
    if (end > size) {
      const needed = Math.ceil(end / CHUNK) * CHUNK;
      memory.grow((needed - size) / PAGE);
    }
    return memory.buffer;
  }

  #append(values: Float32Array) {
    const at = this.#top;
    this.view(at, values.length).set(values);
    this.#top += values.byteLength;
    return at;
  }

  get scratch() {
    return this.#top;
  }

  view(at: number, length: number) {
    return new Float32Array(this.#reserve(at + length * 4), at, length);
  }

  // Place each result immediately after its input. Byte offsets survive memory
  // growth and let successive blocks reuse the area above the residual state.
  linear(weight: Int8Matrix, bias: Float32Array, gelu = false) {
    const { cols, data, rows, scales } = weight;
    const tiled = Math.ceil(rows / ROW_TILE) * ROW_TILE;
    const packed = this.#top;
    const params = packed + tiled * cols;
    this.#top = params + tiled * 12;
    const buffer = this.#reserve(this.#top + data.byteLength);
    new Int8Array(buffer, this.#top, data.length).set(data);
    const floats = new Float32Array(buffer, params, tiled * 3);
    floats.set(scales);
    floats.set(bias, tiled * 2);
    this.#module.pack(this.#top, packed, rows, cols);
    weight.data = new Int8Array(0);
    const module = this.#module;
    return (x: number, n: number) => {
      const out = x + n * cols * 4;
      this.#reserve(out + n * (rows * 4 + cols + 8));
      module.linear(x, n, packed, rows, cols, gelu, out);
      return out;
    };
  }

  attention(at: number, n: number, dim: number, heads: number) {
    const out = at + n * dim * 3 * 4;
    this.#reserve(out + (n * dim + n + 4) * 4);
    this.#module.attention(at, n, dim, heads, out);
    return out;
  }

  norm(gain: Float32Array, bias: Float32Array, epsilon: number) {
    const gainAt = this.#append(gain);
    const biasAt = this.#append(bias);
    const module = this.#module;
    return (at: number, n: number, residual = 0) =>
      module.layer_norm(at, n, gain.length, gainAt, biasAt, epsilon, residual);
  }
}
