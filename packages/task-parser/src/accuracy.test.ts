/**
 * The shipped model end to end on the evaluation sets, scored as
 * `bun training/gen/evaluate.ts` scores them. Fails when a set gets fewer cases
 * right than it does now; raise these when shipping a better model.
 */
import { expect, test } from "bun:test";
import { loadCases, score } from "../training/gen/evaluate";
import { createTaskParser } from "./parser";
import { shippedWeights } from "./test-fixtures";

/**
 * Cases with every field right, and usable (see training/gen/evaluate.ts),
 * per set. testset/test.jsonl isn't held to a floor: it was labelled under
 * an earlier SPEC.md, and test1r is the same inputs labelled under the
 * current one.
 */
const FLOORS: Record<string, { all: number; usable: number }> = {
  handwritten: { all: 33, usable: 33 },
  holidays: { all: 40, usable: 40 },
  test1r: { all: 919, usable: 1096 },
  // Removing localized schedule and duration rules costs 16 rows on both scores.
  test2: { all: 1716, usable: 1832 },
};

const parse = createTaskParser(shippedWeights());
const sets = await loadCases();

test.each(Object.entries(FLOORS))(
  "%s",
  (name, floor) => {
    const { all, usable } = score(parse, sets[name] ?? []);
    expect(all).toBeGreaterThanOrEqual(floor.all);
    expect(usable).toBeGreaterThanOrEqual(floor.usable);
  },
  120_000
);
