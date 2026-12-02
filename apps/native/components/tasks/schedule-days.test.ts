/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { scheduleDays } from "./schedule-days";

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
