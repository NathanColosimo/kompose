/** Every month is drawn as six weeks, so each page is the same height. */
export const MONTH_WEEKS = 6;
/**
 * Weeks start on Sunday (7), in the Month view and wherever a day is picked
 * from a month. Hermes has no `Intl.Locale` to ask for the region's first
 * weekday.
 */
export const WEEK_START = 7;
/** Whole months from `from` to `to`; negative when `to` is earlier. */
export function monthsBetween(
  from: Temporal.PlainYearMonth,
  to: Temporal.PlainYearMonth
): number {
  return (to.year - from.year) * 12 + to.month - from.month;
}
/**
 * The days of a month's page, in rows of seven: whole weeks from the week
 * the 1st is in. `weekStart` is the weekday a week starts on, 1 for Monday
 * to 7 for Sunday.
 */
export function monthGridWeeks(
  month: Temporal.PlainYearMonth,
  weekStart: number
): Temporal.PlainDate[][] {
  const first = month.toPlainDate({ day: 1 });
  const start = first.subtract({ days: (first.dayOfWeek - weekStart + 7) % 7 });
  return Array.from({ length: MONTH_WEEKS }, (_week, week) =>
    Array.from({ length: 7 }, (_day, day) =>
      start.add({ days: week * 7 + day })
    )
  );
}
