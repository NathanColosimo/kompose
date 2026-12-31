import { expect, test } from "bun:test";
import { parityFixture, shippedWeights } from "../test-fixtures";
import type { Encoded } from "./features";
import { encode } from "./features";
import { WordPiece } from "./tokenizer";
import { readWeights } from "./weights";

test("features match Python's for every dumped case", () => {
  const tokenizer = new WordPiece(readWeights(shippedWeights()).vocab);
  const cases = parityFixture("features.json") as (Encoded & {
    tagList: string[];
    text: string;
  })[];
  expect(cases.length).toBeGreaterThan(0);
  for (const { text, tagList, ...expected } of cases) {
    expect(encode(tokenizer, text, tagList), text).toEqual(expected);
  }
});
