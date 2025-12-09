/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { defaultStartTime } from "./schedule-days";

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
