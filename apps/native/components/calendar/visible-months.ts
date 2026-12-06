import type { Temporal } from "temporal-polyfill";

/**
 * The months of the `count` days from `first`, for the calendar's title:
 * "December 2026", or "Nov – Dec 2026" across two months. The year is the
 * last month's, so days across a new year are "Dec – Jan 2027": with both
 * years the title is too long for its size beside the header's buttons.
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
