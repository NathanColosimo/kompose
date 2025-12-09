import { cc } from "bun:ffi";
import { expect, test } from "bun:test";
import { encode } from "@kompose/task-parser/model/features";
import { Kernel } from "@kompose/task-parser/model/kernel";
import { createNetwork } from "@kompose/task-parser/model/network";
import { WordPiece } from "@kompose/task-parser/model/tokenizer";
import { readWeights } from "@kompose/task-parser/model/weights";
import {
  parityFixture,
  shippedWeights,
} from "@kompose/task-parser/test-fixtures";
import { createKernel } from "./kernel";

// The phone's C, compiled by Bun and called with the arguments the Swift
// module passes (ios/TaskParserKernelModule.swift).
const { symbols } = cc({
  source: new URL("./ios/kernel.c", import.meta.url).pathname,
  symbols: {
    task_parser_attention: {
      args: ["ptr", "i32", "i32", "i32", "ptr"],
      returns: "void",
    },
    task_parser_layer_norm: {
      args: ["ptr", "i32", "i32", "ptr", "ptr", "f32", "ptr"],
      returns: "void",
    },
    task_parser_linear: {
      args: ["ptr", "i32", "ptr", "ptr", "ptr", "i32", "i32", "bool", "ptr"],
      returns: "void",
    },
  },
});

const native = createKernel({
  attention: symbols.task_parser_attention,
  layerNorm: (x, n, gain, bias, epsilon, residual) =>
    symbols.task_parser_layer_norm(
      x,
      n,
      gain.length,
      gain,
      bias,
      epsilon,
      residual
    ),
  linear: (x, n, weight, scales, bias, gelu, out) =>
    symbols.task_parser_linear(
      x,
      n,
      weight,
      scales,
      bias,
      scales.length,
      weight.length / scales.length,
      gelu,
      out
    ),
});

// Eight of the fixture's cases: Bun compiles the C without optimizing, so
// each takes a third of a second.
test("the C kernel gives the WebAssembly kernel's logits bit for bit", () => {
  const tokenizer = new WordPiece(readWeights(shippedWeights()).vocab);
  const wasm = createNetwork(readWeights(shippedWeights()), new Kernel());
  const c = createNetwork(readWeights(shippedWeights()), native);
  const cases =
    parityFixture<{ tagList: string[]; text: string }[]>("logits.json");
  for (const { tagList, text } of cases.slice(0, 8)) {
    const encoded = encode(tokenizer, text, tagList);
    expect(c(encoded)).toEqual(wasm(encoded));
  }
}, 60_000);
