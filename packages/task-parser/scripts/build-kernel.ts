// Build src/model/kernel-wasm.ts from src/model/kernel.c with
// `bun scripts/build-kernel.ts`. Needs uv, which fetches a pinned Zig for its
// clang and WebAssembly linker.

import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { $ } from "bun";

// Both builds and the hash come from one copy, so an edit saved mid-build
// can't slip in.
const code = await readFile(new URL("../src/model/kernel.c", import.meta.url));
// The JS allocator and the C packer must agree on the padded row count.
const rowTile = /^#define ROW_TILE (?<rows>\d+)$/mu.exec(code.toString())
  ?.groups?.rows;
if (!rowTile) {
  throw new Error("Missing ROW_TILE in kernel.c");
}
const directory = await mkdtemp(path.join(tmpdir(), "task-parser-kernel-"));
const source = path.join(directory, "kernel.c");
await writeFile(source, code);

async function compile(features: string[]) {
  const out = path.join(directory, `${features.length}.wasm`);
  await $`uvx --from ziglang==0.17.1 python -m ziglang cc ${[
    "-target",
    "wasm32-freestanding",
    "-O3",
    "-g0",
    "-ffp-contract=off",
    "-mbulk-memory",
    ...features,
    "-nostdlib",
    "-Wl,--no-entry",
    "-Wl,--export=__heap_base",
    "-Wl,-z,stack-size=8192",
    "-o",
    out,
    source,
  ]}`;
  return (await readFile(out)).toString("base64");
}

const plainKernel = await compile(["-msimd128"]);
const relaxedKernel = await compile(["-msimd128", "-mrelaxed-simd"]);
await rm(directory, { recursive: true });
await writeFile(
  new URL("../src/model/kernel-wasm.ts", import.meta.url),
  `/** Generated from kernel.c by scripts/build-kernel.ts; do not edit. */
/** kernel.c's SHA-256: kernel.test.ts fails when the C changes without a rebuild. */
export const KERNEL_SOURCE_SHA256 =
  "${createHash("sha256").update(code).digest("hex")}";
export const ROW_TILE = ${rowTile};
export const KERNEL_WASM =
  "${plainKernel}";
/** The same kernel with relaxed SIMD's int8 dot product. */
export const KERNEL_RELAXED_WASM =
  "${relaxedKernel}";
`
);
console.log(
  `kernels: ${plainKernel.length} / ${relaxedKernel.length} base64 chars`
);
