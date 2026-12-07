// Build src/model/kernel-wasm.ts from WAT with bun scripts/build-kernel.ts.
import { writeFile } from "node:fs/promises";

const BLOCK = [0, 1, 2, 3];
const vectors = (fn: (i: number) => string) => BLOCK.map(fn).join("\n");
const ROW_TILE = 4 * BLOCK.length;

function loop(
  counter: string,
  limit: string,
  step: number,
  from?: string | null
) {
  const start = from ? `(local.get $${from})` : "(i32.const 0)";
  return (body: TemplateStringsArray, ...code: string[]) => `
    ${from === null ? "" : `(local.set $${counter} ${start})`}
    (block $${counter}_done (loop $${counter}_next
      (br_if $${counter}_done (i32.ge_u (local.get $${counter}) (local.get $${limit})))
      ${String.raw(body, ...code)}
      (local.set $${counter} (i32.add (local.get $${counter}) (i32.const ${step})))
      (br $${counter}_next)))`;
}

// Preserve the reduction order in each lane pair.
const reduce = (op: string, v: string) => {
  const lane = (i: number) =>
    `(${op.slice(0, 3)}x4.extract_lane ${i} (local.get ${v}))`;
  return `(${op} (${op} ${lane(0)} ${lane(1)}) (${op} ${lane(2)} ${lane(3)}))`;
};

const f4 = (value: number) => `(f32x4.splat (f32.const ${value}))`;

// Transpose four-byte words into output tiles and sum each signed row.
const PACK = `(func (export "pack")
    (param $src i32) (param $dst i32) (param $sums i32) (param $rows i32) (param $cols i32)
    (local $r i32) (local $c i32) (local $end i32) (local $out i32) (local $v v128) (local $sum v128)
    ${loop("r", "rows", 1, null)`
      (local.set $c (i32.add (local.get $src) (i32.mul (local.get $r) (local.get $cols))))
      (local.set $end (i32.add (local.get $c) (local.get $cols)))
      (local.set $out (i32.add (local.get $dst) (i32.add
        (i32.mul (i32.and (local.get $r) (i32.const ${-ROW_TILE})) (local.get $cols))
        (i32.shl (i32.and (local.get $r) (i32.const ${ROW_TILE - 1})) (i32.const 2)))))
      (local.set $sum (v128.const i32x4 0 0 0 0))
      ${loop("c", "end", 16, null)`
        (local.set $v (v128.load (local.get $c)))
        ${vectors((i) => `(v128.store32_lane offset=${i * ROW_TILE * 4} ${i} (local.get $out) (local.get $v))`)}
        (local.set $out (i32.add (local.get $out) (i32.const ${ROW_TILE * 16})))
        (local.set $sum (i32x4.add (local.get $sum) (i32x4.extadd_pairwise_i16x8_s (i16x8.extadd_pairwise_i8x16_s (local.get $v)))))
      `}
      (f32.store (i32.add (local.get $sums) (i32.shl (local.get $r) (i32.const 2))) (f32.convert_i32_s ${reduce("i32.add", "$sum")}))
    `})`;

// Pack one group of columns from four output rows into each vector. A splat
// broadcasts the matching activations, so each i32 lane accumulates a whole
// output without a horizontal reduction. Plain SIMD accumulates even and odd bytes separately.
function linear(relaxed: boolean) {
  const dot = (i: number) => {
    const w = `(v128.load offset=${i * 16} (local.get $wp))`;
    if (relaxed) {
      return `(local.set $a${i} (i32x4.relaxed_dot_i8x16_i7x16_add_s ${w} (local.get $v) (local.get $a${i})))`;
    }
    // Split each pair of packed signed weights into even and odd i16 lanes.
    return `(local.set $wv ${w})
      (local.set $a${i} (i32x4.add (local.get $a${i}) (i32x4.add
        (i32x4.dot_i16x8_s (i16x8.shr_s (i16x8.shl (local.get $wv) (i32.const 8)) (i32.const 8)) (local.get $lo))
        (i32x4.dot_i16x8_s (i16x8.shr_s (local.get $wv) (i32.const 8)) (local.get $hi)))))`;
  };
  return `  (func (export "linear")
    (param $x i32) (param $n i32) (param $w i32) (param $rows i32)
    (param $cols i32) (param $out i32)
    (local $t i32) (local $r i32) (local $wp i32) (local $xp i32) (local $c i32) (local $o i32)
    (local $v v128) (local $wv v128) (local $lo v128) (local $hi v128) ${vectors((i) => `(local $a${i} v128)`)}
    ${loop("r", "rows", ROW_TILE, null)`
      ${loop("t", "n", 1)`
        (local.set $wp (i32.add (local.get $w) (i32.mul (local.get $r) (local.get $cols))))
        (local.set $xp (i32.add (local.get $x) (i32.mul (local.get $t) (local.get $cols))))
        ${vectors((i) => `(local.set $a${i} (v128.const i32x4 0 0 0 0))`)}
        ${loop("c", "cols", 4)`
          (local.set $v (v128.load32_splat (i32.add (local.get $xp) (local.get $c))))
          ${
            relaxed
              ? ""
              : `(local.set $lo (v128.and (local.get $v) (i16x8.splat (i32.const 255))))
            (local.set $hi (i16x8.shr_u (local.get $v) (i32.const 8)))`
          }
          ${vectors(dot)}
          (local.set $wp (i32.add (local.get $wp) (i32.const ${ROW_TILE * 4})))
        `}
        (local.set $o (i32.add (local.get $out) (i32.shl (i32.add (i32.mul (local.get $t) (local.get $rows)) (local.get $r)) (i32.const 2))))
        ${vectors((i) => `(v128.store offset=${i * 16} (local.get $o) (local.get $a${i}))`)}
      `}
    `})`;
}

// Within ±127, adding 1.5 · 2²³ rounds to nearest-even. The low mantissa
// bits then hold the integer offset from the bias, without a saturating cast.
const ROUND_BIAS = 1.5 * 2 ** 23;
const quantBias = "(i32x4.splat (i32.const 0x4b3fffc1))"; // bits(1.5 · 2²³) − 63

// Quantize each row to ±63 around its midpoint, then shift to 0–126.
// Dequantization undoes the shift using the exact integer row sum.
const CONVERSIONS = `  (func (export "quantize")
    (param $x i32) (param $n i32) (param $cols i32) (param $q i32) (param $meta i32)
    (local $t i32) (local $c i32) (local $row i32) (local $end i32) (local $out i32)
    (local $lo v128) (local $hi v128) (local $v v128) (local $mid v128) (local $inv v128)
    (local $min f32) (local $max f32) (local $half f32)
    ${vectors((i) => `(local $part${i} v128)`)}
    ${loop("t", "n", 1, null)`
      (local.set $row (i32.add (local.get $x) (i32.shl (i32.mul (local.get $t) (local.get $cols)) (i32.const 2))))
      (local.set $end (i32.add (local.get $row) (i32.shl (local.get $cols) (i32.const 2))))
      (local.set $lo (v128.load (local.get $row)))
      (local.set $hi (local.get $lo))
      ${loop("c", "end", 16, "row")`
        (local.set $v (v128.load (local.get $c)))
        (local.set $lo (f32x4.pmin (local.get $lo) (local.get $v)))
        (local.set $hi (f32x4.pmax (local.get $hi) (local.get $v)))
      `}
      (local.set $min ${reduce("f32.min", "$lo")})
      (local.set $max ${reduce("f32.max", "$hi")})
      (local.set $half (f32.mul (f32.sub (local.get $max) (local.get $min)) (f32.const 0.5)))
      (local.set $mid (f32x4.splat (f32.mul (f32.add (local.get $max) (local.get $min)) (f32.const 0.5))))
      (local.set $inv (f32x4.splat (select (f32.div (f32.const 63) (local.get $half)) (f32.const 0) (f32.gt (local.get $half) (f32.const 0)))))
      (f32.store (i32.add (local.get $meta) (i32.shl (local.get $t) (i32.const 3))) (f32.div (local.get $half) (f32.const 63)))
      (f32.store offset=4 (i32.add (local.get $meta) (i32.shl (local.get $t) (i32.const 3))) (f32x4.extract_lane 0 (local.get $mid)))
      (local.set $out (i32.add (local.get $q) (i32.mul (local.get $t) (local.get $cols))))
      ${loop("c", "end", 64, "row")`
        ${vectors((i) => `(local.set $part${i} (i32x4.sub (f32x4.add ${f4(ROUND_BIAS)} (f32x4.mul (f32x4.sub (v128.load offset=${i * 16} (local.get $c)) (local.get $mid)) (local.get $inv))) ${quantBias}))`)}
        (v128.store (local.get $out) (i8x16.narrow_i16x8_s (i16x8.narrow_i32x4_s (local.get $part0) (local.get $part1)) (i16x8.narrow_i32x4_s (local.get $part2) (local.get $part3))))
        (local.set $out (i32.add (local.get $out) (i32.const 16)))
      `}
    `})
  (func (export "dequantize")
    (param $sums i32) (param $n i32) (param $rows i32) (param $meta i32)
    (param $scales i32) (local $rowSums i32) (local $bias i32)
    (local $t i32) (local $r i32) (local $at i32) (local $scale v128) (local $mid v128) (local $rowSum v128)
    (local.set $rowSums (i32.add (local.get $scales) (i32.shl (local.get $rows) (i32.const 2))))
    (local.set $bias (i32.add (local.get $rowSums) (i32.shl (local.get $rows) (i32.const 2))))
    ${loop("t", "n", 1, null)`
      (local.set $scale (v128.load32_splat (i32.add (local.get $meta) (i32.shl (local.get $t) (i32.const 3)))))
      (local.set $mid (v128.load32_splat offset=4 (i32.add (local.get $meta) (i32.shl (local.get $t) (i32.const 3)))))
      ${loop("r", "rows", 4)`
        (local.set $at (i32.shl (i32.add (i32.mul (local.get $t) (local.get $rows)) (local.get $r)) (i32.const 2)))
        (local.set $rowSum (v128.load (i32.add (local.get $rowSums) (i32.shl (local.get $r) (i32.const 2)))))
        (v128.store (i32.add (local.get $sums) (local.get $at))
          (f32x4.add
            (f32x4.mul
              (f32x4.add
                (f32x4.mul
                  (f32x4.sub (f32x4.convert_i32x4_s (v128.load (i32.add (local.get $sums) (local.get $at)))) (f32x4.mul (local.get $rowSum) ${f4(63)}))
                  (local.get $scale))
                (f32x4.mul (local.get $mid) (local.get $rowSum)))
              (v128.load (i32.add (local.get $scales) (i32.shl (local.get $r) (i32.const 2)))))
            (v128.load (i32.add (local.get $bias) (i32.shl (local.get $r) (i32.const 2))))))
      `}
    `})`;

const polynomial = (x: string, ...coefficients: number[]) =>
  coefficients
    .map(f4)
    .reduceRight(
      (tail, coefficient) =>
        `(f32x4.add ${coefficient} (f32x4.mul (local.get $${x}) ${tail}))`
    );

// exp(x) = 2^i · 2^f, with a degree-5 polynomial for 2^f (relative error ~2e-7).
const EXP_LOCALS = "(local $expT v128) (local $expI v128) (local $expF v128)";
const exp = (input: string) => `
    (local.set $expT (f32x4.mul (f32x4.pmax (f32x4.pmin ${input} ${f4(88)}) ${f4(-87)}) ${f4(Math.LOG2E)}))
    (local.set $expI (f32x4.floor (local.get $expT)))
    (local.set $expF (f32x4.sub (local.get $expT) (local.get $expI)))
    (local.set $expT (f32x4.mul
      ${polynomial("expF", 1, Math.LN2, 0.240_226_5, 0.055_504_11, 0.009_618_129, 0.001_333_355)}
      (i32x4.shl (f32x4.add (local.get $expI) ${f4(ROUND_BIAS + 127)}) (i32.const 23))))`;

// Exact GELU (x · Φ(x)), using the Abramowitz and Stegun 7.1.26 erf approximation.
const GELU = `(func (export "gelu") (param $at i32) (param $count i32)
    (local $end i32) (local $v v128) (local $z v128) (local $t v128) (local $erf v128)
    ${EXP_LOCALS}
    (local.set $end (i32.add (local.get $at) (i32.shl (local.get $count) (i32.const 2))))
    ${loop("at", "end", 16, null)`
      (local.set $v (v128.load (local.get $at)))
      (local.set $z (f32x4.mul (f32x4.abs (local.get $v)) ${f4(Math.SQRT1_2)}))
      (local.set $t (f32x4.div ${f4(1)} (f32x4.add ${f4(1)} (f32x4.mul ${f4(0.327_591_1)} (local.get $z)))))
      ${exp("(f32x4.neg (f32x4.mul (local.get $z) (local.get $z)))")}
      (local.set $erf (f32x4.sub ${f4(1)} (f32x4.mul
        (f32x4.mul (local.get $t)
          ${polynomial("t", 0.254_829_592, -0.284_496_736, 1.421_413_741, -1.453_152_027, 1.061_405_429)})
        (local.get $expT))))
      ;; erf takes the sign of v.
      (local.set $erf (v128.or (local.get $erf) (v128.and (local.get $v) (v128.const i32x4 0x80000000 0x80000000 0x80000000 0x80000000))))
      (v128.store (local.get $at) (f32x4.mul (f32x4.mul ${f4(0.5)} (local.get $v)) (f32x4.add ${f4(1)} (local.get $erf))))
    `})`;

const add = (a: string, b: string) =>
  `(i32.add (local.get $${a}) (local.get $${b}))`;
const bump = (a: string, b: string) => `(local.set $${a} ${add(a, b)})`;
const zeroAccumulators = vectors(
  (i) => `(local.set $a${i} (v128.const f32x4 0 0 0 0))`
);

/** Softmax(Q·Kᵀ · scale)·V. The head width is a multiple of 16 floats. */
const ATTENTION = `  (func (export "attention")
    (param $qkv i32) (param $n i32) (param $dim i32) (param $heads i32)
    (param $scale f32) (param $scores i32) (param $out i32)
    (local $h i32) (local $t i32) (local $c i32) (local $size i32)
    (local $stride i32) (local $width i32) (local $head i32) (local $end i32) (local $j i32)
    (local $q i32) (local $k i32) (local $v i32) (local $o i32)
    (local $key i32) (local $value i32)
    (local $e v128) (local $max f32) (local $sum f32) (local $s f32) (local $acc v128)
    ${vectors((i) => `(local $a${i} v128)`)}
    ${EXP_LOCALS}
    (local.set $width (i32.shl (local.get $dim) (i32.const 2)))
    (local.set $size (i32.div_u (local.get $width) (local.get $heads)))
    (local.set $stride (i32.mul (local.get $width) (i32.const 3)))
    (local.set $end (i32.add (local.get $scores) (i32.shl (local.get $n) (i32.const 2))))
    (v128.store (local.get $end) ${f4(-1e30)})
    ${loop("h", "heads", 1, null)`
      (local.set $head (i32.mul (local.get $h) (local.get $size)))
      (local.set $q ${add("qkv", "head")})
      (local.set $key ${add("q", "width")})
      (local.set $value ${add("key", "width")})
      (local.set $o ${add("out", "head")})
      ${loop("t", "n", 1)`
        (local.set $k (local.get $key))
        (local.set $max (f32.const -1e30))
        ${loop("j", "end", 4, "scores")`
          ${zeroAccumulators}
          ${loop("c", "size", 64)`
            ${vectors(
              (i) => `(local.set $a${i} (f32x4.add (local.get $a${i}) (f32x4.mul
              (v128.load offset=${16 * i} ${add("q", "c")})
              (v128.load offset=${16 * i} ${add("k", "c")}))))`
            )}
          `}
          (local.set $acc (f32x4.add (f32x4.add (local.get $a0) (local.get $a1)) (f32x4.add (local.get $a2) (local.get $a3))))
          (local.set $s (f32.mul (local.get $scale) ${reduce("f32.add", "$acc")}))
          (f32.store (local.get $j) (local.get $s))
          (local.set $max (f32.max (local.get $max) (local.get $s)))
          ${bump("k", "stride")}
        `}
        (local.set $sum (f32.const 0))
        ${loop("j", "end", 16, "scores")`
          ${exp("(f32x4.sub (v128.load (local.get $j)) (f32x4.splat (local.get $max)))")}
          (v128.store (local.get $j) (local.get $expT))
          (local.set $sum (f32.add (local.get $sum) ${reduce("f32.add", "$expT")}))
        `}
        ;; Restore the padding overwritten by the last group.
        (v128.store (local.get $end) ${f4(-1e30)})
        ${loop("c", "size", 64)`
          ${zeroAccumulators}
          (local.set $v ${add("value", "c")})
          ${loop("j", "end", 4, "scores")`
            (local.set $e (v128.load32_splat (local.get $j)))
            ${vectors((i) => `(local.set $a${i} (f32x4.add (local.get $a${i}) (f32x4.mul (local.get $e) (v128.load offset=${i * 16} (local.get $v)))))`)}
            ${bump("v", "stride")}
          `}
          (local.set $e (f32x4.splat (f32.div (f32.const 1) (local.get $sum))))
          ${vectors((i) => `(v128.store offset=${i * 16} ${add("o", "c")} (f32x4.mul (local.get $a${i}) (local.get $e)))`)}
        `}
        ${bump("q", "stride")}
        ${bump("o", "width")}
      `}
    `})`;

// Normalize each token in place. The width is a multiple of four floats.
const LAYER_NORM = `  (func (export "layer_norm")
    (param $x i32) (param $n i32) (param $dim i32) (param $gain i32)
    (param $bias i32) (param $epsilon f32) (param $residual i32)
    (local $t i32) (local $c i32) (local $row i32) (local $bytes i32)
    (local $acc v128) (local $d v128) (local $mean v128) (local $inv v128)
    (local.set $bytes (i32.shl (local.get $dim) (i32.const 2)))
    (if (local.get $residual) (then
      (local.set $row (i32.mul (local.get $n) (local.get $bytes)))
      ${loop("c", "row", 16)`
        (v128.store ${add("x", "c")} (f32x4.add (v128.load ${add("x", "c")}) (v128.load ${add("residual", "c")})))
      `}))
    ${loop("t", "n", 1, null)`
      (local.set $row (i32.add (local.get $x) (i32.mul (local.get $t) (local.get $bytes))))
      (local.set $acc (v128.const f32x4 0 0 0 0))
      ${loop("c", "bytes", 16)`
        (local.set $acc (f32x4.add (local.get $acc) (v128.load (i32.add (local.get $row) (local.get $c)))))
      `}
      (local.set $mean (f32x4.splat (f32.div ${reduce("f32.add", "$acc")} (f32.convert_i32_u (local.get $dim)))))
      (local.set $acc (v128.const f32x4 0 0 0 0))
      ${loop("c", "bytes", 16)`
        (local.set $d (f32x4.sub (v128.load (i32.add (local.get $row) (local.get $c))) (local.get $mean)))
        (local.set $acc (f32x4.add (local.get $acc) (f32x4.mul (local.get $d) (local.get $d))))
      `}
      (local.set $inv (f32x4.splat (f32.div (f32.const 1) (f32.sqrt (f32.add (f32.div ${reduce("f32.add", "$acc")} (f32.convert_i32_u (local.get $dim))) (local.get $epsilon))))))
      ${loop("c", "bytes", 16)`
        (v128.store (i32.add (local.get $row) (local.get $c))
          (f32x4.add
            (f32x4.mul (f32x4.mul (f32x4.sub (v128.load (i32.add (local.get $row) (local.get $c))) (local.get $mean)) (local.get $inv)) (v128.load (i32.add (local.get $gain) (local.get $c))))
            (v128.load (i32.add (local.get $bias) (local.get $c)))))
      `}
    `})`;

const kernel = (relaxed: boolean) => `(module
  (memory (export "memory") 1)
${PACK}
${linear(relaxed)}
${CONVERSIONS}
${GELU}
${ATTENTION}
${LAYER_NORM}
)
`;

const wabt = await (await import("wabt")).default();
function compile(relaxed: boolean) {
  const module = wabt.parseWat("kernel.wat", kernel(relaxed), {
    relaxed_simd: relaxed,
    simd: true,
  });
  module.validate();
  return Buffer.from(module.toBinary({}).buffer).toString("base64");
}
const plainKernel = compile(false);
const relaxedKernel = compile(true);
await writeFile(
  new URL("../src/model/kernel-wasm.ts", import.meta.url),
  `/** Generated by scripts/build-kernel.ts; do not edit. */
export const ROW_TILE = ${ROW_TILE};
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
