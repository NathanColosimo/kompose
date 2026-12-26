/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { defaultStartTime, scheduleDays } from "./schedule-days";

const days = (today: string) =>
  Object.fromEntries(
    scheduleDays(Temporal.PlainDate.from(today)).map((day) => [
      day.label,
      day.date?.toString() ?? null,
    ])
  );

test("offers today, tomorrow, Saturday, next Monday and no date", () => {
  // A Wednesday.
  expect(days("2026-12-02")).toEqual({
    "Next week": "2026-12-07",
    "No date": null,
    "This weekend": "2026-12-05",
    Today: "2026-12-02",
    Tomorrow: "2026-12-03",
  });
});

test("on a Saturday or Sunday, this weekend is today", () => {
  expect(days("2026-12-05")["This weekend"]).toBe("2026-12-05");
  expect(days("2026-12-06")["This weekend"]).toBe("2026-12-06");
});

test("next week is the Monday after today, from a Monday too", () => {
  expect(days("2026-12-06")["Next week"]).toBe("2026-12-07");
  expect(days("2026-12-07")["Next week"]).toBe("2026-12-14");
});

const startTime = (day: string, now: string) =>
  defaultStartTime(
    Temporal.PlainDate.from(day),
    Temporal.PlainDateTime.from(now)
  ).toString();

test("a time added to a task that starts today is the next half hour", () => {
  expect(startTime("2026-12-06", "2026-12-06T10:10")).toBe("10:30:00");
  expect(startTime("2026-12-06", "2026-12-06T10:30")).toBe("11:00:00");
});

test("late at night it is 11:30 PM, not midnight at the day's start", () => {
  expect(startTime("2026-12-06", "2026-12-06T23:45")).toBe("23:30:00");
});

test("a time added to a task on another day is 9:00 AM", () => {
  expect(startTime("2026-12-08", "2026-12-06T22:10")).toBe("09:00:00");
  expect(startTime("2026-12-05", "2026-12-06T22:10")).toBe("09:00:00");
});
