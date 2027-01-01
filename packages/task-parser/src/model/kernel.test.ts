import { describe, expect, test } from "bun:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { instantiateKernel, Kernel } from "./kernel";
import {
  KERNEL_RELAXED_WASM,
  KERNEL_SOURCE_SHA256,
  KERNEL_WASM,
  ROW_TILE,
} from "./kernel-wasm";
import type { Int8Matrix } from "./weights";

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

const next = random(7);
const n = 13;
// Exercise both a complete tile and the padded final tile.
const rows = ROW_TILE + 2;
const cols = 64;
const x = Float32Array.from({ length: n * cols }, () => next() * 6 - 2);
const weight: Int8Matrix = {
  cols,
  data: Int8Array.from({ length: rows * cols }, () =>
    Math.round(next() * 254 - 127)
  ),
  rows,
  scales: Float32Array.from({ length: rows }, () => 0.001 + next() * 0.01),
};
const bias = Float32Array.from({ length: rows }, () => next() - 0.5);

/** x · Wᵀ + bias in float64 from the dequantized weights. */
function reference() {
  const out = new Float64Array(n * rows);
  for (let t = 0; t < n; t += 1) {
    for (let r = 0; r < rows; r += 1) {
      let sum = 0;
      for (let c = 0; c < cols; c += 1) {
        sum +=
          (x[t * cols + c] as number) *
          (weight.data[r * cols + c] as number) *
          (weight.scales[r] as number);
      }
      out[t * rows + r] = sum + (bias[r] as number);
    }
  }
  return out;
}

/** x · Wᵀ + bias through a kernel (placing takes the matrix's data). */
function kernelLinear(binary: string) {
  const module = instantiateKernel(binary);
  assert.ok(module, "Invalid WebAssembly kernel");
  const kernel = new Kernel(module);
  const linear = kernel.linear({ ...weight }, bias);
  kernel.view(kernel.scratch, x.length).set(x);
  return kernel.view(linear(kernel.scratch, n), n * rows);
}

// Probe the instruction independently so a broken relaxed build fails the test.
// (func (param v128) (result v128) local.get 0 local.get 0 local.get 0
//   i32x4.relaxed_dot_i8x16_i7x16_add_s)
const supportsRelaxedDot = WebAssembly.validate(
  new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 6, 1, 96, 1, 123, 1, 123, 3, 2, 1, 0, 10,
    13, 1, 11, 0, 32, 0, 32, 0, 32, 0, 253, 147, 2, 11,
  ])
);

describe("int8 kernel", () => {
  // The phone compiles kernel.c itself, so stale WebAssembly would make the
  // web and the phone disagree.
  test("the WebAssembly is built from the current kernel.c", () => {
    const source = readFileSync(new URL("./kernel.c", import.meta.url));
    expect(createHash("sha256").update(source).digest("hex")).toBe(
      KERNEL_SOURCE_SHA256
    );
  });
  test.skipIf(!supportsRelaxedDot)(
    "relaxed and plain SIMD give the same sums",
    () => {
      expect(KERNEL_RELAXED_WASM).not.toBe(KERNEL_WASM);
      expect(kernelLinear(KERNEL_RELAXED_WASM)).toEqual(
        kernelLinear(KERNEL_WASM)
      );
    }
  );

  test("7-bit activations stay close to float math", () => {
    const expected = reference();
    const got = kernelLinear(KERNEL_WASM);
    let worst = 0;
    let largest = 0;
    for (const [i, value] of expected.entries()) {
      worst = Math.max(worst, Math.abs(value - (got[i] as number)));
      largest = Math.max(largest, Math.abs(value));
    }
    // Each activation is off by at most half a step of (max − min) / 126.
    expect(worst / largest).toBeLessThan(0.02);
  });
});
