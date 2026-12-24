/// <reference types="bun" />

import { expect, test } from "bun:test";
import {
  badgeTop,
  breakAtSoftHyphen,
  cutTitle,
  fitBlockRest,
  hyphenate,
  isStub,
  laneCount,
  laneTitleFits,
  lineBottoms,
  minBlockHeight,
  textAboveBadge,
  titleTextWidth,
  wholeLinesHeight,
  wholeWordsThatFit,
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

test("a later word split across visible lines gets a chance to hyphenate", () => {
  const lines = ["Organize ", "bookmark", "s"];
  expect(wholeWordsThatFit(lines, 4, "Organize bookmarks")).toBe("hyphenate");
  expect(wholeWordsThatFit(lines, 2, "Organize bookmarks")).toBe(1);
  expect(wholeWordsThatFit(["Buy ", "XY", "Z"], 3, "Buy XYZ")).toBe(1);
});

test("no word fits when the first is too long for a line", () => {
  expect(wholeWordsThatFit(["Dent", "ist"], 3)).toBe(0);
});

test("a word broken at a soft hyphen is whole", () => {
  expect(
    wholeWordsThatFit(["Quar\u00AD", "terly ", "plan\u00AD", "ning"], 4)
  ).toBeNull();
});

test("a word broken at a soft hyphen onto the line out of sight is cut", () => {
  expect(
    wholeWordsThatFit(["Quar\u00AD", "terly ", "plan\u00AD", "ning"], 3)
  ).toBe(1);
});

test("a word broken at a set break is whole", () => {
  expect(wholeWordsThatFit(["plan-\u200B", "ning"], 2)).toBeNull();
  expect(wholeWordsThatFit(["Deep plan-\u200B", "ning"], 1)).toBe(1);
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

test("a line that ends at a set break gets no second one", () => {
  expect(
    breakAtSoftHyphen("In\u00ADter-\u200Bview", ["In\u00ADter-\u200B", "view"])
  ).toBeNull();
});

test("a title iOS broke only at soft hyphens and spaces needs no break set", () => {
  expect(
    breakAtSoftHyphen("Quar\u00ADter\u00ADly", ["Quar\u00AD", "ter\u00ADly"])
  ).toBeNull();
  // A word too long for a line before its first soft hyphen: nothing to set.
  expect(breakAtSoftHyphen("Standup", ["Stan", "dup"])).toBeNull();
});

test("a first word with too few letters on its line is a stub", () => {
  expect(isStub("Ro")).toBe(true);
  expect(isStub("Stand")).toBe(true);
  expect(isStub("Standu")).toBe(false);
  expect(isStub("Re\u00ADfa")).toBe(true);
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
// 375pt one; a 2-day column's is 156pt, a 1-day column's 329pt and a day
// of the week's 44pt.
test("a 3-day column has two lanes, a 2-day three, and 1 day four", () => {
  expect(laneCount(104, 1)).toBe(2);
  expect(laneCount(95, 1)).toBe(2);
  expect(laneCount(156, 1)).toBe(3);
  expect(laneCount(329, 1)).toBe(4);
});

test("a day of the week has one lane", () => {
  expect(laneCount(44, 1)).toBe(1);
});

test("larger text needs wider lanes", () => {
  expect(laneCount(104, 1.5)).toBe(1);
  expect(laneCount(156, 1.5)).toBe(2);
});

test("measures a title in the titles' face", () => {
  // Geist Medium's advances, as iOS sets them.
  expect(titleTextWidth("Roadmap", 10)).toBeCloseTo(45, 1);
  expect(titleTextWidth("Standup", 9)).toBeCloseTo(36.2, 1);
});

test("a lane fits a title whose first word it shows whole", () => {
  // Three lanes of a 2-day column are 52pt, 41 for text at 10pt.
  expect(laneTitleFits("Roadmap review", 52, 1)).toBe(false);
  expect(laneTitleFits("Dentist", 52, 1)).toBe(true);
  // A word it may break at a hyphen fits by its pieces: "Plan-", "ning".
  expect(laneTitleFits("Planning", 52, 1)).toBe(true);
  // Two lanes are 78pt: a block that wide sets its words on wider lines.
  expect(laneTitleFits("Roadmap review", 78, 1)).toBe(true);
  // A week's day is slim, 9pt: 33pt holds "Design", not "Standup".
  expect(laneTitleFits("Design critique", 44, 1)).toBe(true);
  expect(laneTitleFits("Standup", 44, 1)).toBe(false);
});

// Below, a point a minute from midnight, as in a week's hour of 60pt.
const run = (top: number, bottom: number) => ({ bottom, top });

test("a badge leaves a tall block's title above it", () => {
  // A run at 7:30 behind a flight from 7:15: at 7:30 the flight would keep
  // one line; 56pt down it keeps four.
  expect(badgeTop(run(435, 815), 450)).toBe(491);
});

test("a badge marks when the blocks it counts start, where that covers no text", () => {
  // A meeting at 11:00 behind deep work from 10:00, which keeps its four
  // lines above the badge there.
  expect(badgeTop(run(600, 720), 660)).toBe(660);
});

test("a badge on a short block sits at its foot", () => {
  // A 1:1 at 2:00 behind a task from 2:00 to 2:45: its foot leaves it the
  // most lines.
  expect(badgeTop(run(840, 885), 840)).toBe(869);
});

test("a badge never covers a block's first line where it fits under it", () => {
  // A dentist at 9:30 behind a 30pt standup: the standup's one line fits
  // above the badge at its foot.
  expect(badgeTop(run(570, 600), 570)).toBe(584);
  // A block too short for a line above a badge has it at its top.
  expect(badgeTop(run(570, 592), 570)).toBe(570);
});

test("a block's text stops above its badge", () => {
  expect(textAboveBadge({ bottom: 885, top: 840 }, 869)).toBe(29);
});

test("a block keeps its text where its badge is at its top", () => {
  expect(textAboveBadge({ bottom: 885, top: 840 }, 846)).toBeUndefined();
});
