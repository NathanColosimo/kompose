/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import type { MonthStrip } from "./month-grid";
import { jumpedMonthStrip, lastLoadedDay, monthStripSlots } from "./month-grid";

const month = (text: string) => Temporal.PlainYearMonth.from(text);

/** The months drawn, in order. */
function drawn(strip: MonthStrip, settled: MonthStrip | null) {
  return monthStripSlots(strip, settled).map((slot) =>
    strip.origin.add({ months: slot }).toString()
  );
}

const resting: MonthStrip = {
  center: month("2026-12"),
  month: month("2026-12"),
  origin: month("2026-12"),
};

test("the first draw is the month in view; two each side follow", () => {
  expect(drawn(resting, null)).toEqual(["2026-12"]);
  expect(drawn(resting, resting)).toEqual([
    "2026-10",
    "2026-11",
    "2026-12",
    "2027-01",
    "2027-02",
  ]);
});

test("turning a month draws nothing new until the strip comes to rest", () => {
  const turning = { ...resting, month: month("2027-01") };
  expect(drawn(turning, resting)).toEqual(drawn(resting, resting));

  // A second swipe before it rests reaches the edge of what is drawn.
  const again = { ...turning, center: turning.month, month: month("2027-02") };
  expect(drawn(again, resting)).toEqual(drawn(resting, resting));
});

test("a jump shows the new month in the slot the old one had", () => {
  const paged = {
    ...resting,
    center: month("2027-02"),
    month: month("2027-02"),
  };
  const jumped = jumpedMonthStrip(paged, month("2026-12"));
  expect(jumped.origin.toString()).toBe("2026-10");
  // The months around the old one stay drawn until the new one's are.
  expect(drawn(jumped, paged)).toEqual([
    "2026-12",
    "2027-01",
    "2027-02",
    "2027-03",
    "2027-04",
  ]);
});

test("the Month has loaded up to two months past the day's own", () => {
  expect(lastLoadedDay(Temporal.PlainDate.from("2026-12-22")).toString()).toBe(
    "2027-02-28"
  );
});
