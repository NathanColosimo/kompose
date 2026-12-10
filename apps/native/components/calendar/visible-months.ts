import type { Temporal } from "temporal-polyfill";

/**
 * The year is the last month's ("Dec – Jan 2027"): with both years the
 * title is too long for its size beside the header's buttons.
 */
export function visibleMonthsTitle(
  first: Temporal.PlainDate,
  count: number,
  locale?: string
): string {
  const last = first.add({ days: count - 1 });
  if (first.month === last.month) {
    return first.toLocaleString(locale, { month: "long", year: "numeric" });
  }
  const start = first.toLocaleString(locale, { month: "short" });
  const end = last.toLocaleString(locale, { month: "short", year: "numeric" });
  return `${start} – ${end}`;
}
