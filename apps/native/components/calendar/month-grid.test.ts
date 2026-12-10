/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { monthGridWeeks } from "./month-grid";

const month = (text: string) => Temporal.PlainYearMonth.from(text);

test("a month's page is six whole weeks from the week of the 1st", () => {
  // December 2026 starts on a Tuesday.
  const weeks = monthGridWeeks(month("2026-12"));
  expect(weeks.map((week) => week.length)).toEqual([7, 7, 7, 7, 7, 7]);
  expect(weeks[0]?.[0]?.toString()).toBe("2026-11-29");
  expect(weeks[5]?.[6]?.toString()).toBe("2027-01-09");
});

test("a month that starts on the week's first day starts its page", () => {
  // February 2026 starts on a Sunday.
  expect(monthGridWeeks(month("2026-02"))[0]?.[0]?.toString()).toBe(
    "2026-02-01"
  );
});

test("a page holds every day of its month, whatever the month's length", () => {
  // 28 days from a Sunday, 29 in a leap year, 30, and 31 from a Saturday,
  // whose 30th and 31st are a sixth week.
  for (const text of ["2026-02", "2028-02", "2026-11", "2026-08"]) {
    const inMonth = monthGridWeeks(month(text))
      .flat()
      .map((day) => day.toString())
      .filter((day) => day.startsWith(text));
    expect(inMonth.length).toBe(month(text).daysInMonth);
    expect(inMonth[0]).toBe(`${text}-01`);
  }
});
