/// <reference types="bun" />

import { expect, test } from "bun:test";
import { fitBlockRest, lineBottoms, wholeLinesHeight } from "./block-fit";

test("a row that doesn't fit whole is left out", () => {
  expect(fitBlockRest({ detailCount: 2, roomPt: 20, scale: 1 })).toEqual({
    descriptionLines: 0,
    rows: 1,
  });
});

test("the description takes whole lines under the rows", () => {
  // Two rows (30pt), a 2pt gap, then 41pt: three 13pt lines.
  expect(fitBlockRest({ detailCount: 2, roomPt: 73, scale: 1 })).toEqual({
    descriptionLines: 3,
    rows: 2,
  });
});

test("a line that would be cut short is left out", () => {
  expect(fitBlockRest({ detailCount: 0, roomPt: 14, scale: 1 })).toEqual({
    descriptionLines: 0,
    rows: 0,
  });
  expect(fitBlockRest({ detailCount: 0, roomPt: 15, scale: 1 })).toEqual({
    descriptionLines: 1,
    rows: 0,
  });
});

test("larger system text fits fewer lines", () => {
  expect(fitBlockRest({ detailCount: 1, roomPt: 73, scale: 1.5 })).toEqual({
    descriptionLines: 2,
    rows: 1,
  });
});

test("no room shows nothing", () => {
  expect(fitBlockRest({ detailCount: 2, roomPt: -4, scale: 1 })).toEqual({
    descriptionLines: 0,
    rows: 0,
  });
});

test("text with less room than its lines shows the whole lines that fit", () => {
  // Two title lines, the time, one detail row.
  const bottoms = lineBottoms({
    descriptionLines: 0,
    hasTime: true,
    rows: 1,
    scale: 1,
    titleLinePt: 14,
    titleLines: 2,
  });
  expect(bottoms).toEqual([14, 28, 41, 56]);
  expect(wholeLinesHeight(80, bottoms)).toBe(56);
  // The detail row would be cut in half: it is left out.
  expect(wholeLinesHeight(50, bottoms)).toBe(41);
  // One line of title always shows.
  expect(wholeLinesHeight(6, bottoms)).toBe(14);
});
