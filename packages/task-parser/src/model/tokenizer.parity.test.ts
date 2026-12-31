import { expect, test } from "bun:test";
import { parityFixture, shippedWeights } from "../test-fixtures";
import { WordPiece } from "./tokenizer";
import { readWeights } from "./weights";

test("WordPiece matches Hugging Face ids and offsets on every dumped case", () => {
  const tokenizer = new WordPiece(readWeights(shippedWeights()).vocab);
  const cases =
    parityFixture<
      { ids: number[]; offsets: [number, number][]; text: string }[]
    >("tokenizer.json");
  // dump_parity.py writes seven fixed probes even without a dataset.
  expect(cases.length).toBeGreaterThan(7);
  for (const { ids, offsets, text } of cases) {
    const pieces = tokenizer.encode(text);
    expect(
      pieces.map((p) => p.id),
      text
    ).toEqual(ids);
    expect(
      pieces.map((p) => [p.start, p.end]),
      text
    ).toEqual(offsets);
  }
});
