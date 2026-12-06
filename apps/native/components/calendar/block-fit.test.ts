/// <reference types="bun" />

import { expect, test } from "bun:test";
import {
  cutTitle,
  fitBlockRest,
  lineBottoms,
  minBlockHeight,
  shownColumns,
  wholeLinesHeight,
  wholeWordsThatFit,
} from "./block-fit";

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

test("a short block is drawn a line tall when nothing starts under it", () => {
  // A 15-minute block at 9:30, 14pt tall, and the next block at 10:00.
  expect(minBlockHeight({ gap: 1, top: 570, tops: [570, 600] })).toBe(22);
  expect(minBlockHeight({ gap: 1, top: 570, tops: [570] })).toBe(22);
});

test("a short block stops at the block that starts right under it", () => {
  // The next block starts at 9:45: no more room than the 15 minutes.
  expect(minBlockHeight({ gap: 1, top: 570, tops: [570, 585] })).toBe(14);
  // One that started earlier, or at the same time, is beside it or under it.
  expect(minBlockHeight({ gap: 1, top: 570, tops: [435, 570, 570] })).toBe(22);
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

test("a title that fits its lines with every word whole is drawn as it is", () => {
  expect(wholeWordsThatFit(["Lunch ", "with ", "Sam"], 4)).toBeNull();
  expect(wholeWordsThatFit(["Follow-", "up call"], 2)).toBeNull();
});

test("a title with more lines than it may take keeps the words on those lines", () => {
  expect(
    wholeWordsThatFit(["Design ", "review — ", "mobile ", "nav and more"], 3)
  ).toBe(4);
});

test("a title is cut before a word too long for a line", () => {
  expect(
    wholeWordsThatFit(["Design ", "review — ", "mobile ", "navigat", "ion"], 5)
  ).toBe(4);
  // The last line it may take ends inside the word.
  expect(wholeWordsThatFit(["Team ", "offsi", "te plan"], 2)).toBe(1);
});

test("no word fits when the first is too long for a line", () => {
  expect(wholeWordsThatFit(["Dent", "ist"], 3)).toBe(0);
});

test("an ellipsis alone on a line doesn't fit", () => {
  expect(wholeWordsThatFit(["Lunch ", "with", "…"], 3)).toBe(1);
});

test("a cut title ends after a word, not a dash", () => {
  const words = ["Design", "review", "—", "mobile", "navigation"];
  expect(cutTitle(words, 4)).toBe("Design review — mobile…");
  expect(cutTitle(words, 3)).toBe("Design review…");
  expect(cutTitle(words, 0)).toBe("Design…");
});

// A 3-day column's block area is 104pt on a 402pt phone and 95pt on a
// 375pt one; a 2-day column's is 156pt and a 1-day column's 329pt.
test("two events side by side in a 3-day column both show", () => {
  expect(shownColumns({ columns: 2, scale: 1, width: 104 })).toBe(2);
  expect(shownColumns({ columns: 2, scale: 1, width: 95 })).toBe(2);
});

test("three or more in a 3-day column show one, beside the tile", () => {
  expect(shownColumns({ columns: 3, scale: 1, width: 104 })).toBe(1);
  expect(shownColumns({ columns: 6, scale: 1, width: 104 })).toBe(1);
});

test("a 2-day column shows three side by side, and two of four", () => {
  expect(shownColumns({ columns: 3, scale: 1, width: 156 })).toBe(3);
  expect(shownColumns({ columns: 4, scale: 1, width: 156 })).toBe(2);
});

test("a 1-day column shows seven side by side, and six of eight", () => {
  expect(shownColumns({ columns: 7, scale: 1, width: 329 })).toBe(7);
  expect(shownColumns({ columns: 8, scale: 1, width: 329 })).toBe(6);
});

test("larger text needs wider columns", () => {
  expect(shownColumns({ columns: 2, scale: 1.5, width: 104 })).toBe(1);
  expect(shownColumns({ columns: 3, scale: 1.5, width: 156 })).toBe(2);
});

test("one column is always drawn, and a lone block has no tile", () => {
  expect(shownColumns({ columns: 4, scale: 1, width: 40 })).toBe(1);
  expect(shownColumns({ columns: 1, scale: 1, width: 20 })).toBe(1);
});

test("the tile never stands for nothing", () => {
  // Two columns of 44pt are too narrow; one of them goes behind the tile.
  expect(shownColumns({ columns: 2, scale: 1, width: 88 })).toBe(1);
});
