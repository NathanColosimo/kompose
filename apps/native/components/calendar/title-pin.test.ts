/// <reference types="bun" />

import { expect, test } from "bun:test";
import { pinnedTextRoom, pinnedTextTop } from "./title-pin";

/** A block with a badge over it from 135 to 315. */
const spans = [
  { bottom: 135, top: 0 },
  { bottom: 380, top: 315 },
];

test("the text stays in its place while the block's top is on screen", () => {
  expect(pinnedTextTop(-40, spans, 18)).toBe(0);
  expect(pinnedTextTop(0, spans, 18)).toBe(0);
  // A block 15 minutes in covers the rest of its start.
  const short = [
    { bottom: 15, top: 0 },
    { bottom: 480, top: 390 },
  ];
  expect(pinnedTextTop(-40, short, 20)).toBe(0);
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
