import { expect, test } from "bun:test";
import type { TaskRecurrence } from "@kompose/db/schema/task";
import { Temporal } from "temporal-polyfill";
import { generateOccurrences } from "../src/lib/recurrence";

const dates = (start: string, recurrence: TaskRecurrence) =>
  generateOccurrences(recurrence, Temporal.PlainDate.from(start)).map(String);

test("every third day, across the end of a month", () => {
  expect(dates("2026-01-30", { count: 4, freq: "DAILY", interval: 3 })).toEqual(
    ["2026-01-30", "2026-02-02", "2026-02-05", "2026-02-08"]
  );
});

test("without an end it stops at 52, and a longer count is kept", () => {
  const endless = dates("2026-01-01", { freq: "DAILY", interval: 1 });
  expect(endless).toHaveLength(52);
  expect(endless.at(-1)).toBe("2026-02-21");
  const long = dates("2026-01-01", { count: 60, freq: "DAILY", interval: 1 });
  expect(long).toHaveLength(60);
  expect(long.at(-1)).toBe("2026-03-01");
});

test("the until date is included, and one before the start gives nothing", () => {
  const daily = { freq: "DAILY", interval: 1 } as const;
  expect(dates("2026-01-01", { ...daily, until: "2026-01-03" })).toEqual([
    "2026-01-01",
    "2026-01-02",
    "2026-01-03",
  ]);
  expect(dates("2026-01-01", { ...daily, until: "2025-12-31" })).toEqual([]);
});

test("the count or the until date ends it, whichever comes first", () => {
  const daily = { freq: "DAILY", interval: 1 } as const;
  expect(
    dates("2026-01-01", { ...daily, count: 2, until: "2026-01-10" })
  ).toEqual(["2026-01-01", "2026-01-02"]);
  expect(
    dates("2026-01-01", { ...daily, count: 10, until: "2026-01-02" })
  ).toEqual(["2026-01-01", "2026-01-02"]);
});

test("weekly from a Wednesday leaves out that week's Monday", () => {
  expect(
    dates("2026-01-07", {
      byDay: ["MO", "WE", "FR"],
      count: 5,
      freq: "WEEKLY",
      interval: 1,
    })
  ).toEqual([
    "2026-01-07",
    "2026-01-09",
    "2026-01-12",
    "2026-01-14",
    "2026-01-16",
  ]);
});

test("every other week from a Sunday, the last day of its week", () => {
  expect(
    dates("2026-01-04", {
      byDay: ["SU", "TU"],
      count: 5,
      freq: "WEEKLY",
      interval: 2,
    })
  ).toEqual([
    "2026-01-04",
    "2026-01-13",
    "2026-01-18",
    "2026-01-27",
    "2026-02-01",
  ]);
});

test("weekly ends on the until date in the middle of a week", () => {
  const weekly = {
    byDay: ["MO", "TH"] as ("MO" | "TH")[],
    freq: "WEEKLY",
    interval: 1,
  } as const;
  const three = ["2026-01-05", "2026-01-08", "2026-01-12"];
  expect(dates("2026-01-05", { ...weekly, until: "2026-01-12" })).toEqual(
    three
  );
  expect(dates("2026-01-05", { ...weekly, until: "2026-01-14" })).toEqual(
    three
  );
  expect(dates("2026-01-05", { ...weekly, until: "2026-01-15" })).toEqual([
    ...three,
    "2026-01-15",
  ]);
});

test("monthly on the 31st falls to the last day of a shorter month", () => {
  const monthly = { byMonthDay: 31, freq: "MONTHLY", interval: 1 } as const;
  expect(dates("2026-01-31", { ...monthly, count: 4 })).toEqual([
    "2026-01-31",
    "2026-02-28",
    "2026-03-31",
    "2026-04-30",
  ]);
  expect(dates("2028-02-01", { ...monthly, count: 1 })).toEqual(["2028-02-29"]);
});

test("monthly on a day already past starts an interval later", () => {
  expect(
    dates("2026-01-20", {
      byMonthDay: 10,
      count: 3,
      freq: "MONTHLY",
      interval: 2,
    })
  ).toEqual(["2026-03-10", "2026-05-10", "2026-07-10"]);
});

test("monthly includes the until date and nothing after it", () => {
  const monthly = { byMonthDay: 15, freq: "MONTHLY", interval: 1 } as const;
  const two = ["2026-01-15", "2026-02-15"];
  expect(dates("2026-01-15", { ...monthly, until: "2026-03-14" })).toEqual(two);
  expect(dates("2026-01-15", { ...monthly, until: "2026-03-15" })).toEqual([
    ...two,
    "2026-03-15",
  ]);
});

test("every other year, up to and including the until date", () => {
  const yearly = { freq: "YEARLY", interval: 2 } as const;
  expect(dates("2026-05-17", { ...yearly, count: 3 })).toEqual([
    "2026-05-17",
    "2028-05-17",
    "2030-05-17",
  ]);
  expect(dates("2026-05-17", { ...yearly, until: "2028-05-17" })).toEqual([
    "2026-05-17",
    "2028-05-17",
  ]);
});

test("yearly from 29 February falls to the 28th until the next leap year", () => {
  expect(
    dates("2024-02-29", { count: 5, freq: "YEARLY", interval: 1 })
  ).toEqual([
    "2024-02-29",
    "2025-02-28",
    "2026-02-28",
    "2027-02-28",
    "2028-02-29",
  ]);
});
