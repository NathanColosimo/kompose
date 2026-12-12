import type { Temporal } from "temporal-polyfill";

/** Two, so a second swipe that starts before the first has settled still finds its month drawn. */
const MONTHS_AROUND = 2;

export function monthsBetween(
  from: Temporal.PlainYearMonth,
  to: Temporal.PlainYearMonth
): number {
  return (to.year - from.year) * 12 + to.month - from.month;
}

export interface MonthStrip {
  /** The month whose neighbours are drawn. */
  center: Temporal.PlainYearMonth;
  /** The month in view, or being slid to. */
  month: Temporal.PlainYearMonth;
  /** The month at slot 0. */
  origin: Temporal.PlainYearMonth;
}

/** The new month takes the old one's slot, so the strip shows it without moving. */
export function jumpedMonthStrip(
  strip: MonthStrip,
  month: Temporal.PlainYearMonth
): MonthStrip {
  const slot = monthsBetween(strip.origin, strip.month);
  return { center: month, month, origin: month.subtract({ months: slot }) };
}

/**
 * The slots to draw, in order. `settled` is the deferred copy of `strip`, so
 * the month in view is drawn first and its neighbours follow.
 */
export function monthStripSlots(
  strip: MonthStrip,
  settled: MonthStrip | null
): number[] {
  const slots = new Set([
    monthsBetween(strip.origin, strip.month),
    monthsBetween(strip.origin, strip.center),
  ]);
  if (settled) {
    const center = monthsBetween(strip.origin, settled.center);
    for (
      let slot = center - MONTHS_AROUND;
      slot <= center + MONTHS_AROUND;
      slot += 1
    ) {
      slots.add(slot);
    }
  }
  return [...slots].sort((a, b) => a - b);
}

export function monthsToLoad(month: Temporal.PlainYearMonth) {
  return {
    first: month.subtract({ months: MONTHS_AROUND }),
    last: month.add({ months: MONTHS_AROUND }),
  };
}

export function lastLoadedDay(day: Temporal.PlainDate): Temporal.PlainDate {
  const { last } = monthsToLoad(day.toPlainYearMonth());
  return last.toPlainDate({ day: last.daysInMonth });
}
