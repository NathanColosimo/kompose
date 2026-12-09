/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { firstScrollTop } from "./first-scroll";

const HOUR = 60;
const today = Temporal.PlainDate.from("2026-12-08");
const at = (time: string) =>
  Temporal.PlainDateTime.from(`2026-12-08T${time}`).toZonedDateTime(
    "America/New_York"
  );
/** The hour at the grid's top for a week from today. */
const topHour = (time: string, isWorkspace = true, viewportHeight = 900) =>
  (firstScrollTop({
    days: 7,
    first: today,
    hourHeight: HOUR,
    isWorkspace,
    now: at(time),
    viewportHeight,
  }) +
    10) /
  HOUR;

test("in 7 AM's window, the grid opens at 7 AM", () => {
  expect(topHour("09:30")).toBe(7);
  expect(topHour("07:00")).toBe(7);
});

test("before 7 AM, the hour before now is at the top", () => {
  expect(topHour("06:38")).toBe(6);
  expect(topHour("06:10")).toBe(5);
  expect(topHour("04:45")).toBe(4);
});

test("just after midnight, the grid starts at midnight", () => {
  expect(
    firstScrollTop({
      days: 7,
      first: today,
      hourHeight: HOUR,
      isWorkspace: true,
      now: at("00:10"),
      viewportHeight: 900,
    })
  ).toBe(0);
});

test("late in the day, now is a third of the way down", () => {
  // 600 pt of grid from 7 AM ends before 5 PM.
  expect(topHour("17:00", true, 600)).toBeCloseTo(17 - 10 / 3 + 10 / HOUR);
  // Near midnight it stops at the day's end.
  expect(topHour("23:30", true, 600)).toBeCloseTo(14 + 10 / HOUR);
});

test("a week without today, or the phone, opens at 7 AM", () => {
  expect(
    (firstScrollTop({
      days: 7,
      first: today.add({ days: 7 }),
      hourHeight: HOUR,
      isWorkspace: true,
      now: at("05:00"),
      viewportHeight: 900,
    }) +
      10) /
      HOUR
  ).toBe(7);
  expect(topHour("05:00", false)).toBe(7);
});
