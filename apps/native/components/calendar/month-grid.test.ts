/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import type { MonthStrip } from "./month-grid";
import {
  jumpedMonthStrip,
  lastLoadedDay,
  monthStripSlots,
  withNextMonth,
} from "./month-grid";

const month = (text: string) => Temporal.PlainYearMonth.from(text);

/** The months drawn, in order. */
function drawn(strip: MonthStrip) {
  return monthStripSlots(strip).map((slot) =>
    strip.origin.add({ months: slot }).toString()
  );
}

/** The strip after each further draw, until there is no month left to draw. */
function steps(strip: MonthStrip): MonthStrip[] {
  const next = withNextMonth(strip);
  return next === strip ? [] : [next, ...steps(next)];
}

const opened: MonthStrip = {
  center: month("2026-12"),
  drawn: [month("2026-12")],
  month: month("2026-12"),
  origin: month("2026-12"),
};
const resting = steps(opened).at(-1) ?? opened;

test("the first draw is the month in view; two each side follow, one at a time", () => {
  expect([opened, ...steps(opened)].map(drawn)).toEqual([
    ["2026-12"],
    ["2026-12", "2027-01"],
    ["2026-11", "2026-12", "2027-01"],
    ["2026-11", "2026-12", "2027-01", "2027-02"],
    ["2026-10", "2026-11", "2026-12", "2027-01", "2027-02"],
  ]);
});

test("turning a month draws nothing new until the strip comes to rest", () => {
  const turning = { ...resting, month: month("2027-01") };
  expect(drawn(turning)).toEqual(drawn(resting));
  expect(steps(turning)).toEqual([]);

  const rested = { ...turning, center: turning.month };
  expect(drawn(rested)).toEqual(drawn(resting));
  expect(steps(rested).map(drawn)).toEqual([
    ["2026-11", "2026-12", "2027-01", "2027-02", "2027-03"],
  ]);

  // A second swipe before it rests reaches the edge of what is drawn.
  const again = { ...turning, month: month("2027-02") };
  expect(drawn(again)).toEqual(drawn(resting));
});

test("turning faster than months are drawn still draws the one in view", () => {
  const ahead = {
    ...opened,
    center: month("2027-01"),
    month: month("2027-02"),
  };
  expect(drawn(ahead)).toEqual(["2026-12", "2027-01", "2027-02"]);
});

test("a jump shows the new month in the slot the old one had", () => {
  const paged = {
    ...resting,
    center: month("2027-02"),
    month: month("2027-02"),
  };
  const jumped = jumpedMonthStrip(paged, month("2026-12"));
  expect(jumped.origin.toString()).toBe("2026-10");
  expect(jumped.drawn).toHaveLength(5);
  expect(steps(jumped)).toEqual([]);

  const far = jumpedMonthStrip(resting, month("2027-08"));
  expect(drawn(far)).toEqual([...drawn(resting), "2027-08"]);
  expect(steps(far).map(drawn)[0]).toEqual(["2027-08", "2027-09"]);

  // Two swipes before the neighbours are drawn still leave August in reach.
  const turned = { ...far, center: month("2027-09"), month: month("2027-10") };
  expect(drawn(turned)).toContain("2027-08");
});

test("the Month has loaded up to two months past the day's own", () => {
  expect(lastLoadedDay(Temporal.PlainDate.from("2026-12-22")).toString()).toBe(
    "2027-02-28"
  );
});
