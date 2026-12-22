/// <reference types="bun" />

import { expect, test } from "bun:test";
import {
  breakAtSoftHyphen,
  fitBlockRest,
  fitTitle,
  hyphenate,
  lineBottoms,
  minBlockHeight,
  wholeLinesHeight,
} from "./block-fit";

/** A title's soft hyphens shown as "-". */
const shown = (title: string) => hyphenate(title).replaceAll("\u00AD", "-");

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

/** What the calendar draws of a title: the lines, or the text to try next. */
const fit = (lines: string[], maxLines: number) =>
  fitTitle(lines.join(""), lines, maxLines);

test("a title with more lines than it may take is cut on the last one", () => {
  expect(fit(["Lunch ", "with ", "Sam"], 4)).toBe(3);
  expect(fit(["Design ", "review — ", "mobile ", "nav and more"], 3)).toBe(3);
  // The last line may end inside a word: "Team offsi…".
  expect(fit(["Team ", "offsi", "te plan"], 2)).toBe(2);
});

test("a word split before the last line breaks at a syllable instead", () => {
  const lines = ["Organize ", "bookmark", "s"];
  expect(fit(lines, 4)).toBe(hyphenate("Organize bookmarks"));
  expect(fit(lines, 2)).toBe(2);
});

test("a title ends at a split word that has no syllable to break at", () => {
  expect(fit(["Buy ", "XY", "Z ", "today"], 4)).toBe(2);
});

test("a title with under six letters of its first word is not drawn", () => {
  expect(fit(["Ro", "admap review"], 1)).toBe(0);
  expect(fit(["Stand", "up"], 3)).toBe(0);
  expect(fit(["Standu", "p"], 1)).toBe(1);
  // A short first word that is whole says enough.
  expect(fit(["Call ", "mom"], 1)).toBe(1);
});

test("a word broken at a hyphen is not split", () => {
  expect(fit(["Follow-", "up call"], 2)).toBe(2);
  expect(fit(["Quar\u00AD", "terly ", "plan\u00AD", "ning"], 4)).toBe(4);
  expect(fit(["plan-\u200B", "ning"], 2)).toBe(2);
});

test("a word iOS breaks past a soft hyphen breaks at the hyphen instead", () => {
  const text = "Quar\u00ADter\u00ADly plan\u00ADning";
  expect(
    breakAtSoftHyphen(text, [
      "Quar\u00AD",
      "ter\u00ADly ",
      "plan\u00ADn",
      "ing",
    ])
  ).toBe("Quar\u00ADter\u00ADly plan-\u200Bning");
});

test("a title iOS broke only at soft hyphens and spaces needs no break set", () => {
  expect(
    breakAtSoftHyphen("Quar\u00ADter\u00ADly", ["Quar\u00AD", "ter\u00ADly"])
  ).toBeNull();
  // A word too long for a line before its first soft hyphen: nothing to set.
  expect(breakAtSoftHyphen("Standup", ["Stan", "dup"])).toBeNull();
});

test("long words break between syllables", () => {
  expect(shown("Quarterly planning")).toBe("Quar-ter-ly plan-ning");
  expect(shown("Refactor calendar grid")).toBe("Refac-tor cal-en-dar grid");
  expect(shown("Farmers market")).toBe("Farm-ers mar-ket");
  expect(shown("Prototype")).toBe("Pro-to-type");
  expect(shown("Morning run")).toBe("Morn-ing run");
});

test("a word with no break in the patterns stays whole", () => {
  expect(shown("Standup")).toBe("Standup");
  expect(shown("Roadmap review")).toBe("Roadmap re-view");
});

test("short words and names stay whole", () => {
  expect(shown("Call mom")).toBe("Call mom");
  expect(shown("Lunch with Sam")).toBe("Lunch with Sam");
  expect(shown("Flight to SFO (UA 512)")).toBe("Flight to SFO (UA 512)");
  expect(shown("1:1 with Priya")).toBe("1:1 with Priya");
});
