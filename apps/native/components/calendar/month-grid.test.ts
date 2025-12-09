/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { monthGridWeeks } from "./month-grid";

const SUNDAY = 7;
const month = (text: string) => Temporal.PlainYearMonth.from(text);

test("a month's page is six whole weeks from the week of the 1st", () => {
  // December 2026 starts on a Tuesday.
  const weeks = monthGridWeeks(month("2026-12"), SUNDAY);
  expect(weeks.map((week) => week.length)).toEqual([7, 7, 7, 7, 7, 7]);
  expect(weeks[0]?.[0]?.toString()).toBe("2026-11-29");
  expect(weeks[5]?.[6]?.toString()).toBe("2027-01-09");
});

test("a month that starts on the week's first day starts its page", () => {
  // February 2026 starts on a Sunday; with Monday weeks it starts a row late.
  expect(monthGridWeeks(month("2026-02"), SUNDAY)[0]?.[0]?.toString()).toBe(
    "2026-02-01"
  );
  expect(monthGridWeeks(month("2026-02"), 1)[0]?.[0]?.toString()).toBe(
    "2026-01-26"
  );
});

/** Every day of a month's page, in order, as YYYY-MM-DD. */
const pageDays = (text: string, weekStart: number) =>
  monthGridWeeks(month(text), weekStart)
    .flat()
    .map((day) => day.toString());

test("every row of a page starts on the week's first day", () => {
  for (const weekStart of [SUNDAY, 1]) {
    for (const week of monthGridWeeks(month("2026-12"), weekStart)) {
      expect(week[0]?.dayOfWeek).toBe(weekStart);
    }
  }
});

test("a page holds every day of its month, whatever the month's length", () => {
  // 28 days from a Sunday, 29 in a leap year, 30, and 31 from a Saturday.
  for (const text of ["2026-02", "2028-02", "2026-11", "2026-08"]) {
    const days = pageDays(text, SUNDAY);
    const inMonth = days.filter((day) => day.startsWith(text));
    expect(inMonth.length).toBe(month(text).daysInMonth);
    expect(inMonth[0]).toBe(`${text}-01`);
  }
});

test("a month of six weeks ends in the page's last row", () => {
  // August 2026 starts on a Saturday: the 30th and 31st are a sixth week.
  const weeks = monthGridWeeks(month("2026-08"), SUNDAY);
  expect(weeks[5]?.slice(0, 2).map((day) => day.toString())).toEqual([
    "2026-08-30",
    "2026-08-31",
  ]);
});

test("a page runs on into the next year, and back into the last", () => {
  expect(pageDays("2026-12", SUNDAY).at(-1)).toBe("2027-01-09");
  // January 2027 starts on a Friday.
  expect(pageDays("2027-01", SUNDAY)[0]).toBe("2026-12-27");
});

test("the days a clock change falls on are each on the page once", () => {
  // In New York the clocks go forward on March 8 and back on November 1,
  // 2026: days of 23 and 25 hours. A page counts days, not hours.
  for (const text of ["2026-03", "2026-11"]) {
    const days = pageDays(text, SUNDAY);
    expect(new Set(days).size).toBe(42);
    days.forEach((day, index) => {
      const next = days[index + 1];
      if (next) {
        expect(Temporal.PlainDate.from(day).until(next).days).toBe(1);
      }
    });
  }
  expect(pageDays("2026-03", SUNDAY).slice(7, 9)).toEqual([
    "2026-03-08",
    "2026-03-09",
  ]);
  expect(pageDays("2026-11", SUNDAY).slice(0, 2)).toEqual([
    "2026-11-01",
    "2026-11-02",
  ]);
});
