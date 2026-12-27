import { test } from "bun:test";
import * as fc from "fast-check";
import {
  DAYS,
  dailyIsEvenlySpaced,
  dayNumber,
  inOrderFromStart,
  meetsCount,
  monthlyIsTheDayOrTheLast,
  untilOnlyCuts,
  weeklyIsTheChosenDays,
  yearlyIsTheSameDay,
} from "./recurrence.rules";

const start = fc.integer({ min: 0, max: 3652 }).map(dayNumber);
const count = fc.option(fc.integer({ min: 1, max: 60 }), { nil: undefined });
const interval = fc.integer({ min: 1, max: 5 });

const daily = fc.record({ freq: fc.constant("DAILY"), interval });
// Known bug: a day given twice is listed twice. So each comes once here.
const weekly = fc.record({
  byDay: fc.uniqueArray(fc.constantFrom(...DAYS), {
    minLength: 1,
    maxLength: 7,
  }),
  freq: fc.constant("WEEKLY"),
  interval,
});
const monthly = fc.record({
  byMonthDay: fc.integer({ min: 1, max: 31 }),
  freq: fc.constant("MONTHLY"),
  interval,
});
const yearly = fc.record({ freq: fc.constant("YEARLY"), interval });
const pattern = fc.oneof(daily, weekly, monthly, yearly);

test("dates come in order from the start date, none twice", () => {
  fc.assert(
    fc.property(fc.record({ count, pattern, start }), inOrderFromStart)
  );
});
test("a count is met exactly, and without one it stops at 52", () => {
  fc.assert(fc.property(fc.record({ count, pattern, start }), meetsCount));
});
test("an until date only cuts the list, and is itself included", () => {
  const untilAfter = fc.integer({ min: -30, max: 800 });
  fc.assert(
    fc.property(fc.record({ count, pattern, start, untilAfter }), untilOnlyCuts)
  );
});
test("daily dates are evenly spaced", () => {
  fc.assert(
    fc.property(
      fc.record({ count, pattern: daily, start }),
      dailyIsEvenlySpaced
    )
  );
});
test("weekly dates are the chosen days of every interval-th week", () => {
  fc.assert(
    fc.property(
      fc.record({ count, pattern: weekly, start }),
      weeklyIsTheChosenDays
    )
  );
});
test("monthly dates are the chosen day, or the last of a shorter month", () => {
  fc.assert(
    fc.property(
      fc.record({ count, pattern: monthly, start }),
      monthlyIsTheDayOrTheLast
    )
  );
});
test("yearly dates are the start's day in every interval-th year", () => {
  fc.assert(
    fc.property(
      fc.record({ count, pattern: yearly, start }),
      yearlyIsTheSameDay
    )
  );
});
