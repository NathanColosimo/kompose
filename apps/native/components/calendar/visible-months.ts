import type { Temporal } from "temporal-polyfill";

/**
 * The months of the `count` days from `first`, for the calendar's title:
 * "December 2026", "Nov – Dec 2026" across months, or "Dec 2026 – Jan 2027"
 * across years.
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
  const start = first.toLocaleString(
    locale,
    first.year === last.year
      ? { month: "short" }
      : { month: "short", year: "numeric" }
  );
  const end = last.toLocaleString(locale, { month: "short", year: "numeric" });
  return `${start} – ${end}`;
}
