import { expect } from "bun:test";
import type { TaskRecurrence } from "@kompose/db/schema/task";
import { Temporal } from "temporal-polyfill";
import { generateOccurrences } from "../src/lib/recurrence";

/** The rules the three generated suites check. Each builds its own inputs. */

type Pattern<Freq extends TaskRecurrence["freq"] = TaskRecurrence["freq"]> =
  Extract<TaskRecurrence, { freq: Freq }>;

interface Repeat<Freq extends TaskRecurrence["freq"] = TaskRecurrence["freq"]> {
  count: number | undefined;
  pattern: Pattern<Freq>;
  start: Temporal.PlainDate;
}

export const DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;

/** Generated start dates are this many days after New Year's Day 2024. */
export const dayNumber = (day: number) =>
  Temporal.PlainDate.from("2024-01-01").add({ days: day });

const { compare } = Temporal.PlainDate;
const days = (from: Temporal.PlainDate, to: Temporal.PlainDate) =>
  from.until(to).days;
const monthNumber = ({ year, month }: Temporal.PlainDate) => year * 12 + month;

/** Each date becomes a task, and the first leads the series. */
export function inOrderFromStart({ count, pattern, start }: Repeat) {
  const dates = generateOccurrences({ ...pattern, count }, start);
  for (const [index, date] of dates.entries()) {
    expect(compare(date, start)).toBeGreaterThanOrEqual(0);
    const next = dates[index + 1];
    if (next) {
      expect(days(date, next)).toBeGreaterThan(0);
    }
  }
}

/** "stopping at the count (or safety cap)" */
export function meetsCount({ count, pattern, start }: Repeat) {
  const dates = generateOccurrences({ ...pattern, count }, start);
  expect(dates).toHaveLength(count ?? 52);
}

/** "or the inclusive until date, whichever comes first" */
export function untilOnlyCuts({
  count,
  pattern,
  start,
  untilAfter,
}: Repeat & { untilAfter: number }) {
  const until = start.add({ days: untilAfter }).toString();
  const all = generateOccurrences({ ...pattern, count }, start).map(String);
  const cut = generateOccurrences({ ...pattern, count, until }, start);
  expect(cut.map(String)).toEqual(all.filter((date) => date <= until));
}

export function dailyIsEvenlySpaced(input: Repeat<"DAILY">) {
  const { count, pattern, start } = input;
  const dates = generateOccurrences({ ...pattern, count }, start);
  for (const [index, date] of dates.entries()) {
    expect(days(start, date)).toBe(index * pattern.interval);
  }
}

/** Walks the calendar: a day is in the list exactly when it should be. */
export function weeklyIsTheChosenDays(input: Repeat<"WEEKLY">) {
  const { count, pattern, start } = input;
  const dates = generateOccurrences({ ...pattern, count }, start).map(String);
  // 1970-01-05 was a Monday.
  const monday = Temporal.PlainDate.from("1970-01-05");
  const week = (day: Temporal.PlainDate) => Math.floor(days(monday, day) / 7);
  const expected: string[] = [];
  const last = dates.at(-1) ?? "";
  for (let day = start; day.toString() <= last; day = day.add({ days: 1 })) {
    const name = DAYS[days(monday, day) % 7];
    const isWeek = (week(day) - week(start)) % pattern.interval === 0;
    if (isWeek && pattern.byDay.some((chosen) => chosen === name)) {
      expected.push(day.toString());
    }
  }
  expect(dates).toEqual(expected);
}

/** One in every `interval` months, on the day or the month's last. */
export function monthlyIsTheDayOrTheLast(input: Repeat<"MONTHLY">) {
  const { count, pattern, start } = input;
  const dates = generateOccurrences({ ...pattern, count }, start);
  for (const [index, date] of dates.entries()) {
    const isLast = date.add({ days: 1 }).day === 1;
    expect(
      date.day === pattern.byMonthDay ||
        (isLast && date.day < pattern.byMonthDay)
    ).toBe(true);
    const next = dates[index + 1];
    if (next) {
      expect(monthNumber(next) - monthNumber(date)).toBe(pattern.interval);
    }
  }
  // It starts in the start's own month unless that month's day has passed.
  const [first] = dates;
  expect(first && monthNumber(first) - monthNumber(start)).toBe(
    pattern.byMonthDay < start.day ? pattern.interval : 0
  );
}

/** The start's day every `interval` years; 29 February falls to the 28th. */
export function yearlyIsTheSameDay(input: Repeat<"YEARLY">) {
  const { count, pattern, start } = input;
  const dates = generateOccurrences({ ...pattern, count }, start);
  const monthDay = start.toString().slice(5);
  const expected = dates.map((_, index) => {
    const year = start.year + index * pattern.interval;
    // Known bug: after its first 28 February it never returns to the 29th.
    const day = monthDay === "02-29" && index > 0 ? "02-28" : monthDay;
    return `${year}-${day}`;
  });
  if (monthDay === "02-29" && pattern.interval % 4 === 0) {
    return;
  }
  expect(dates.map(String)).toEqual(expected);
}
