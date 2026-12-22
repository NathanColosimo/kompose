/// <reference types="bun" />

import { expect, test } from "bun:test";
import { dayLayout, laneCount } from "./day-layout";

const at = (hour: number, minute = 0) => hour * 60 + minute;

const item = (id: string, startMinutes: number, endMinutes: number) => ({
  endMinutes,
  id,
  startMinutes,
  type: "google-event" as const,
});

// A 3-day column's block area is 104pt on a 402pt phone and 95pt on a
// 375pt one; a 2-day column's is 156pt, a 1-day column's 329pt and a day
// of the week's 44pt.
const laid = (areaWidth: number, ...items: ReturnType<typeof item>[]) => {
  const { places, runs } = dayLayout(items, {
    areaWidth,
    minDrawnMinutes: 15,
    textScale: 1,
  });
  return {
    across: Object.fromEntries(
      [...places].map(([id, { left, width }]) => [id, [left, width]])
    ),
    bars: runs.map(({ bars }) => bars.map(({ id, slot }) => `${id} ${slot}`)),
  };
};

test("a short block lies over a long one, which keeps its width", () => {
  expect(
    laid(
      104,
      item("workshop", at(15), at(17)),
      item("reply", at(16, 30), at(16, 45))
    )
  ).toEqual({ across: { reply: [9, 95], workshop: [0, 104] }, bars: [] });
});

test("every block of a deep pile keeps its left edge in view", () => {
  // One every half hour from 9, all until 5.
  const pile = Array.from({ length: 8 }, (_, index) =>
    item(String(index), at(9, 30 * index), at(17))
  );
  const lefts = Object.values(laid(104, ...pile).across).map(([left]) => left);
  expect(lefts).toEqual([0, 9, 18, 27, 36, 40, 44, 48]);
});

test("a wide day has them side by side, while each has room to be read", () => {
  expect(
    laid(
      750,
      item("delivery", at(9), at(12)),
      item("open house", at(9), at(12)),
      item("brunch", at(10), at(12)),
      // Five at once, one more than fit.
      item("a", at(14), at(17)),
      item("b", at(14), at(17)),
      item("c", at(14), at(17)),
      item("d", at(14), at(17)),
      item("e", at(15), at(16))
    ).across
  ).toMatchObject({
    brunch: [500, 250],
    delivery: [0, 250],
    e: [9, 735],
    "open house": [250, 250],
  });
});

test("those with no lane are bars, and the lanes leave them room", () => {
  expect(
    laid(
      104,
      item("planning", at(10, 45), at(12)),
      item("interview", at(10, 45), at(11, 45)),
      item("slides", at(10, 45), at(11, 45)),
      item("rehearsal", at(11), at(11, 30)),
      item("sync", at(13), at(13, 30))
    )
  ).toEqual({
    across: { interview: [46, 46], planning: [0, 46], sync: [0, 104] },
    bars: [["slides 0", "rehearsal 1"]],
  });
});

test("a block over others leaves their bars and the right one's edge in view", () => {
  // Three from 1 to 5, and a call at 2.
  const { across, bars } = laid(
    104,
    item("conference", at(13), at(17)),
    item("offsite", at(13), at(17)),
    item("trip", at(13), at(17)),
    item("call", at(14), at(15))
  );
  expect(bars).toEqual([["trip 0"]]);
  expect(across.call).toEqual([9, 83]);
});

test("no more than three bars are side by side", () => {
  const six = ["a", "b", "c", "d", "e", "f"];
  expect(laid(104, ...six.map((id) => item(id, at(9), at(10))))).toEqual({
    across: { a: [0, 43], b: [43, 43] },
    bars: [["c 0", "d 1", "e 2", "f 2"]],
  });
});

test("of two at the same time, the same one is drawn in any order", () => {
  const a = item("a", at(9), at(10));
  const b = item("b", at(9), at(10));
  expect(laid(44, b, a)).toEqual(laid(44, a, b));
});

test("a narrow day has one lane, and one strip for what it hides", () => {
  expect(
    laid(
      44,
      item("planning", at(10, 45), at(12)),
      item("interview", at(10, 45), at(11, 45)),
      item("rehearsal", at(11), at(11, 30)),
      item("reply", at(13), at(13, 30))
    )
  ).toEqual({
    across: { planning: [0, 38], reply: [0, 44] },
    bars: [["interview 0", "rehearsal 0"]],
  });
});

test("a long item gives a narrow day's lane to the shorter ones in it", () => {
  const flight = item("flight", at(7, 15), at(13, 35));
  const run = item("run", at(7, 30), at(8, 45));
  expect(laid(44, flight, run, item("standup", at(9, 30), at(9, 45)))).toEqual({
    across: { run: [0, 38], standup: [0, 38] },
    bars: [["flight 0"]],
  });
  // With one inside it, that one is the bar: the flight keeps its title.
  expect(laid(44, flight, run)).toEqual({
    across: { flight: [0, 38] },
    bars: [["run 0"]],
  });
});

test("a 3-day column has two lanes, a 2-day three, and 1 day four", () => {
  expect(laneCount(104, 1)).toBe(2);
  expect(laneCount(95, 1)).toBe(2);
  expect(laneCount(156, 1)).toBe(3);
  expect(laneCount(329, 1)).toBe(4);
});

test("larger text needs wider lanes", () => {
  expect(laneCount(104, 1.5)).toBe(1);
  expect(laneCount(156, 1.5)).toBe(2);
});
