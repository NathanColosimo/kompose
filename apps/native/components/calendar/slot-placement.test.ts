/// <reference types="bun" />

import { expect, test } from "bun:test";
import { chooserBarPlace } from "./slot-placement";

const slot = { bottom: 330, top: 300 };
const visible = { bottom: 800, top: 100 };
const above = { bottom: 290, top: 200 };
const below = { bottom: 400, top: 340 };

test("the wide bar goes above a slot with nothing around it", () => {
  expect(
    chooserBarPlace({ barHeight: 50, forms: [[], []], slot, visible })
  ).toEqual({ form: 0, side: "above" });
});

test("the bar goes below when a block is where it would be above", () => {
  expect(
    chooserBarPlace({ barHeight: 50, forms: [[above], [above]], slot, visible })
  ).toEqual({ form: 0, side: "below" });
});

test("the bar keeps to its own day when the wide one would cover a neighbour's block", () => {
  // The next day is busy above and below the slot; the slot's own day
  // only above it.
  expect(
    chooserBarPlace({
      barHeight: 50,
      forms: [[above, below], [above]],
      slot,
      visible,
    })
  ).toEqual({ form: 1, side: "below" });
});

test("the bar goes inside the slot when its own day is busy on both sides", () => {
  expect(
    chooserBarPlace({
      barHeight: 50,
      forms: [
        [above, below],
        [above, below],
      ],
      slot,
      visible,
    })
  ).toBeNull();
});

test("the bar stays in view, and off the block there", () => {
  // The top of the grid is just above the slot: only below is in view.
  const atTop = { bottom: 800, top: 280 };
  expect(
    chooserBarPlace({ barHeight: 50, forms: [[], []], slot, visible: atTop })
  ).toEqual({ form: 0, side: "below" });
  expect(
    chooserBarPlace({
      barHeight: 50,
      forms: [[below], [below]],
      slot,
      visible: atTop,
    })
  ).toBeNull();
});
