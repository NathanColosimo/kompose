/// <reference types="bun" />

import { expect, test } from "bun:test";
import { clearSpans, pinnedTextRoom, pinnedTextTop } from "./title-pin";

test("a block with nothing over it is one clear span", () => {
  expect(clearSpans(300, [])).toEqual([{ bottom: 300, top: 0 }]);
});

test("blocks drawn over a block leave the stretches between them", () => {
  expect(
    clearSpans(380, [
      // Out of order, and the second overlaps the third.
      { bottom: 315, top: 225 },
      { bottom: 150, top: 135 },
      { bottom: 285, top: 165 },
    ])
  ).toEqual([
    { bottom: 135, top: 0 },
    { bottom: 165, top: 150 },
    { bottom: 380, top: 315 },
  ]);
});

test("a cover that runs past the block's end leaves no span after it", () => {
  expect(clearSpans(100, [{ bottom: 140, top: 60 }])).toEqual([
    { bottom: 60, top: 0 },
  ]);
});

const spans = [
  { bottom: 135, top: 0 },
  { bottom: 380, top: 315 },
];

test("the text stays in its place while the block's top is on screen", () => {
  expect(pinnedTextTop(-40, spans, 18)).toBe(0);
  expect(pinnedTextTop(0, spans, 18)).toBe(0);
});

test("the text follows the top of the screen down a clear span", () => {
  expect(pinnedTextTop(60, spans, 18)).toBe(60);
});

test("the text moves to the next clear span when the first has no room left", () => {
  expect(pinnedTextTop(120, spans, 18)).toBe(315);
  expect(pinnedTextTop(200, spans, 18)).toBe(315);
  expect(pinnedTextTop(340, spans, 18)).toBe(340);
});

test("the text goes back to its place when no span has room", () => {
  expect(pinnedTextTop(370, spans, 18)).toBe(0);
});

test("pinned text has the rest of its clear span, and text in its place has no limit", () => {
  expect(pinnedTextRoom(60, spans)).toBe(75);
  expect(pinnedTextRoom(315, spans)).toBe(65);
  expect(pinnedTextRoom(0, spans)).toBeNull();
});
