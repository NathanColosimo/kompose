import type { Temporal } from "temporal-polyfill";

/** Two, so a second swipe that starts before the first has settled still finds its page drawn. */
const PAGES_AROUND = 2;

/**
 * The days whose events are loaded around the picked day: each day a page
 * drawn around its week can show, so a turn lands on a page whose events
 * are there. A week for each page drawn either side, one for the page a turn
 * leaves drawn until it settles, and six because the week can start six
 * days before the picked day.
 */
export function eventDays(picked: Temporal.PlainDate) {
  const days = (PAGES_AROUND + 1) * 7 + 6;
  return {
    first: picked.subtract({ days }),
    last: picked.add({ days }),
  };
}

const FLING_POINTS_PER_SECOND = 400;

export interface DayStrip {
  /** The first day of the page whose neighbours are drawn. */
  center: Temporal.PlainDate;
  /** Days in view at once. */
  count: number;
  /** The first day in view, or being slid to. */
  date: Temporal.PlainDate;
  /** The day at slot 0. */
  origin: Temporal.PlainDate;
}

/** Weeks start on Sunday: Hermes has no `Intl.Locale` to ask for the region's first weekday. */
export function weekOf(day: Temporal.PlainDate): Temporal.PlainDate {
  return day.subtract({ days: day.dayOfWeek % 7 });
}

/** The new date takes the old one's slot, so the strip shows it without moving. */
export function jumpedStrip(
  strip: DayStrip,
  date: Temporal.PlainDate,
  count: number
): DayStrip {
  const slot = strip.origin.until(strip.date).days;
  return { center: date, count, date, origin: date.subtract({ days: slot }) };
}

/**
 * The slots to draw, in order. `settled` is the deferred copy of `strip`, so
 * a jump draws the page in view at once and its neighbours follow.
 */
export function stripSlots(
  strip: DayStrip,
  settled: DayStrip | null,
  today: Temporal.PlainDate,
  kept?: Temporal.PlainDate
): number[] {
  const slots = new Set<number>();
  const add = (from: Temporal.PlainDate, days: number) => {
    const first = strip.origin.until(from).days;
    for (let slot = first; slot < first + days; slot += 1) {
      slots.add(slot);
    }
  };
  add(strip.date, strip.count);
  add(strip.center, strip.count);
  add(today, strip.count);
  if (kept) {
    const first = strip.origin.until(strip.date).days;
    const pages = Math.floor(
      (strip.origin.until(kept).days - first) / strip.count
    );
    add(strip.date.add({ days: pages * strip.count }), strip.count);
  }
  // Neighbours drawn at another day count are the wrong width; they are
  // dropped rather than redrawn before the page in view.
  if (settled?.count === strip.count) {
    add(
      settled.center.subtract({ days: PAGES_AROUND * strip.count }),
      (2 * PAGES_AROUND + 1) * strip.count
    );
  }
  return [...slots].sort((a, b) => a - b);
}

/**
 * Where a released drag comes to rest, in pages from the page it started
 * on. `pointsPerSecond` is positive toward later days.
 */
export function releasePage(pages: number, pointsPerSecond: number): number {
  "worklet";
  if (pointsPerSecond > FLING_POINTS_PER_SECOND) {
    return Math.ceil(pages);
  }
  if (pointsPerSecond < -FLING_POINTS_PER_SECOND) {
    return Math.floor(pages);
  }
  return Math.round(pages);
}
