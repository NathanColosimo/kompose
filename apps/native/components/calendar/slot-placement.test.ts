/// <reference types="bun" />

import { expect, test } from "bun:test";
import { chooserBarPlace } from "./slot-placement";

const slot = { bottom: 330, top: 300 };
const visible = { bottom: 800, top: 100 };
const above = { bottom: 290, top: 200 };
const below = { bottom: 400, top: 340 };
/** The wide bar and the narrow column, over the blocks each would cover. */
const forms = (wide: (typeof above)[], narrow: (typeof above)[]) =>
  [
    { blocks: wide, height: 50 },
    { blocks: narrow, height: 110 },
  ] as const;

test("the wide bar goes above a slot with nothing around it", () => {
  expect(chooserBarPlace({ forms: forms([], []), slot, visible })).toEqual({
    form: 0,
    side: "above",
  });
});

test("the bar goes below when a block is where it would be above", () => {
  expect(
    chooserBarPlace({ forms: forms([above], [above]), slot, visible })
  ).toEqual({ form: 0, side: "below" });
});

test("the bar keeps to its own day when the wide one would cover a neighbour's block", () => {
  // The next day is busy above and below the slot; the slot's own day
  // only above it.
  expect(
    chooserBarPlace({ forms: forms([above, below], [above]), slot, visible })
  ).toEqual({ form: 1, side: "below" });
});

test("the column covers a block above when its own day is busy on both sides", () => {
  expect(
    chooserBarPlace({
      forms: forms([above, below], [above, below]),
      slot,
      visible,
    })
  ).toEqual({ form: 1, side: "above" });
});

test("the bar uses the visible side and falls back to the column when blocked", () => {
  // The top of the grid is just above the slot: only below is in view.
  const atTop = { bottom: 800, top: 280 };
  expect(
    chooserBarPlace({ forms: forms([], []), slot, visible: atTop })
  ).toEqual({ form: 0, side: "below" });
  expect(
    chooserBarPlace({ forms: forms([below], [below]), slot, visible: atTop })
  ).toEqual({ form: 1, side: "below" });
});
