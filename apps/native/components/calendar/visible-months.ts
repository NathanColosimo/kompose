import type { Temporal } from "temporal-polyfill";

/**
 * The months of the `count` days from `first`, for the calendar's title:
 * "December 2026", or "Nov – Dec 2026" across two months. The year is the
 * last month's, so days across a new year are "Dec – Jan 2027": with both
 * years the title is too long for its size beside the header's buttons.
 * `month` "short" is "Dec 2026"; "shortNoYear", "Dec" or "Nov – Dec".
 */
export function visibleMonthsTitle(
  first: Temporal.PlainDate,
  count: number,
  locale?: string,
  month: "long" | "short" | "shortNoYear" = "long"
): string {
  const last = first.add({ days: count - 1 });
  const year = month === "shortNoYear" ? undefined : "numeric";
  if (first.month === last.month) {
    return first.toLocaleString(locale, {
      month: month === "long" ? "long" : "short",
      year,
    });
  }
  const start = first.toLocaleString(locale, { month: "short" });
  const end = last.toLocaleString(locale, { month: "short", year });
  return `${start} – ${end}`;
}
