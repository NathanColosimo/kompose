/// <reference types="bun" />

import { expect, test } from "bun:test";
import {
  BESIDE_MIN_PT,
  besideIndents,
  breakable,
  cutTitle,
  fitBlockRest,
  hyphenated,
  leavesScrap,
  lineBottoms,
  minBlockHeight,
  shownColumns,
  wholeLinesHeight,
  wholeWordsThatFit,
} from "./block-fit";

/** The zero-width space `breakable` puts where a word may break. */
const BREAK = "\u200B";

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
    timeLines: 1,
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

test("in the workspace, one column left out is drawn instead of a tile", () => {
  expect(shownColumns({ columns: 2, minLanePt: 24, scale: 1, width: 85 })).toBe(
    2
  );
  expect(shownColumns({ columns: 2, minLanePt: 24, scale: 1, width: 40 })).toBe(
    1
  );
  expect(shownColumns({ columns: 3, minLanePt: 24, scale: 1, width: 85 })).toBe(
    1
  );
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

test("a run-on title broken inside a word where English doesn't is cut instead", () => {
  expect(leavesScrap(["Dentis", "t"])).toBe(true);
  expect(leavesScrap(["Refact", "or ", "calend", "ar grid"])).toBe(true);
  // A line ends between words with its space, and after a dash or a bracket.
  expect(leavesScrap(["Flight ", "to ", "SFO ", "(UA ", "512)"])).toBe(false);
  expect(leavesScrap(["Plan ", "a ", "trip"])).toBe(false);
});

test("a word may break only where English hyphenates it", () => {
  expect(breakable("Refactor calendar grid")).toBe(
    `Refac${BREAK}tor cal${BREAK}en${BREAK}dar grid`
  );
  expect(breakable("Retrospective")).toBe(
    `Ret${BREAK}ro${BREAK}spec${BREAK}tive`
  );
  expect(breakable("Dentist 1:1")).toBe(`Den${BREAK}tist 1:1`);
  expect(breakable("Lunch")).toBe("Lunch");
});

test("a word broken at a break is not cut", () => {
  expect(
    leavesScrap([`Refac${BREAK}`, "tor ", `cal${BREAK}`, "endar ", "grid"])
  ).toBe(false);
});

test("a run-on title is hyphenated where a line ends inside a word", () => {
  expect(
    hyphenated(
      [`Refac${BREAK}`, "tor ", `cal${BREAK}`, `en${BREAK}`, "dar ", "grid"],
      "Refactor calendar grid"
    )
  ).toBe("Refac-\ntor\ncal-\nen-\ndar\ngrid");
  // Past its last line, the rest stays on it, for iOS to cut.
  expect(hyphenated([`Pre${BREAK}`, "pare "], "Prepare slides")).toBe(
    "Pre-\npare slides"
  );
  // Not between a word and what follows it.
  expect(
    hyphenated(["Flight to ", "SFO (UA ", "512)"], "Flight to SFO (UA 512)")
  ).toBe("Flight to\nSFO (UA\n512)");
  expect(hyphenated(["Other"], "Refactor")).toBe("Refactor");
});

/** A flight with a run beside it, then a meeting that starts inside the flight. */
const MORNING = [
  {
    columnIndex: 0,
    columnSpan: 1,
    endMinutes: 815,
    group: 0,
    stackDepth: 0,
    startMinutes: 435,
    totalColumns: 2,
  },
  {
    columnIndex: 1,
    columnSpan: 1,
    endMinutes: 525,
    group: 0,
    stackDepth: 0,
    startMinutes: 450,
    totalColumns: 2,
  },
  {
    columnIndex: 0,
    columnSpan: 1,
    endMinutes: 720,
    group: 1,
    stackDepth: 1,
    startMinutes: 600,
    totalColumns: 1,
  },
];
const byDepth = (depth: number) => depth * 8;

test("a meeting inside a long block sits beside its lane in a wide day", () => {
  // The flight's lane ends halfway across 400pt; the meeting starts 2pt on.
  expect(besideIndents(MORNING, 400, byDepth)).toEqual(new Map([[1, 202]]));
});

test("in a narrow day the meeting is indented over the block, as before", () => {
  const width = (BESIDE_MIN_PT + 2) * 2 - 1;
  expect(besideIndents(MORNING, width, byDepth).size).toBe(0);
});
