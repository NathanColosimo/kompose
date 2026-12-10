import type { KernelModule } from "@kompose/task-parser/model/kernel";
import { requireOptionalNativeModule } from "expo";

/** ios/TaskParserKernelModule.swift: kernel.c, each function given the memory. */
interface NativeKernel {
  attention: (
    memory: Uint8Array,
    ...args: Parameters<KernelModule["attention"]>
  ) => void;
  layerNorm: (
    memory: Uint8Array,
    ...args: Parameters<KernelModule["layer_norm"]>
  ) => void;
  linear: (
    memory: Uint8Array,
    ...args: Parameters<KernelModule["linear"]>
  ) => void;
  pack: (memory: Uint8Array, ...args: Parameters<KernelModule["pack"]>) => void;
}

const PAGE = 65_536;

/** kernel.ts's view of the native functions, over memory they write in place. */
function kernelModule(kernel: NativeKernel): KernelModule {
  let bytes = new Uint8Array(PAGE);
  return {
    // Offset 0 stays unused: it means no residual, as in WebAssembly, where
    // the heap starts above it.
    heapBase: 16,
    memory: {
      get buffer() {
        return bytes.buffer as ArrayBuffer;
      },
      // Doubling keeps loading the weights from copying them over and over.
      grow(pages: number) {
        const grown = new Uint8Array(
          Math.max(bytes.length + pages * PAGE, bytes.length * 2)
        );
        grown.set(bytes);
        bytes = grown;
      },
    },
    attention: (...args) => kernel.attention(bytes, ...args),
    layer_norm: (...args) => kernel.layerNorm(bytes, ...args),
    linear: (...args) => kernel.linear(bytes, ...args),
    pack: (...args) => kernel.pack(bytes, ...args),
  };
}

const native = requireOptionalNativeModule<NativeKernel>("TaskParserKernel");

/** Null on Android, and in a binary built before the module existed. */
export default native && kernelModule(native);
