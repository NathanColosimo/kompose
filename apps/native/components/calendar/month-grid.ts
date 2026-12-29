import type { Temporal } from "temporal-polyfill";

/** Two, so a second swipe that starts before the first has settled still finds its month drawn. */
const MONTHS_AROUND = 2;
/** The months to draw, from the one at the center, in this order. */
const DRAW_ORDER = [0, 1, -1, MONTHS_AROUND, -MONTHS_AROUND];

export function monthsBetween(
  from: Temporal.PlainYearMonth,
  to: Temporal.PlainYearMonth
): number {
  return (to.year - from.year) * 12 + to.month - from.month;
}

export interface MonthStrip {
  /** The month whose neighbours are drawn. */
  center: Temporal.PlainYearMonth;
  /** The months drawn so far. */
  drawn: Temporal.PlainYearMonth[];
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
  return {
    center: month,
    drawn: strip.drawn.some((drawn) => drawn.equals(month))
      ? strip.drawn
      : [...strip.drawn, month],
    month,
    origin: month.subtract({ months: slot }),
  };
}

/**
 * With one more of the center's neighbours drawn, and none further away. The
 * same strip once all are.
 */
export function withNextMonth(strip: MonthStrip): MonthStrip {
  const slots = monthStripSlots(strip);
  const months = DRAW_ORDER.map((away) => strip.center.add({ months: away }));
  const isDrawn = (month: Temporal.PlainYearMonth) =>
    slots.includes(monthsBetween(strip.origin, month));
  const next = months.find((month) => !isDrawn(month));
  return next ? { ...strip, drawn: [...months.filter(isDrawn), next] } : strip;
}

/** The slots to draw, in order. */
export function monthStripSlots(strip: MonthStrip): number[] {
  const months = [strip.month, strip.center, ...strip.drawn];
  const slots = new Set(
    months.map((month) => monthsBetween(strip.origin, month))
  );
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
