import type { Temporal } from "temporal-polyfill";
import { weekOf } from "./day-paging";

/** Every month is drawn as six weeks, so each page is the same height. */
export const MONTH_WEEKS = 6;
export function monthsBetween(
  from: Temporal.PlainYearMonth,
  to: Temporal.PlainYearMonth
): number {
  return (to.year - from.year) * 12 + to.month - from.month;
}
export function monthGridWeeks(
  month: Temporal.PlainYearMonth
): Temporal.PlainDate[][] {
  const start = weekOf(month.toPlainDate({ day: 1 }));
  return Array.from({ length: MONTH_WEEKS }, (_week, week) =>
    Array.from({ length: 7 }, (_day, day) =>
      start.add({ days: week * 7 + day })
    )
  );
}
