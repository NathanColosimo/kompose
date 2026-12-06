import type { Temporal } from "temporal-polyfill";

/**
 * Pages kept drawn on each side of the one in view. Two, so a second swipe
 * that starts before the first has settled still finds its page drawn.
 */
const PAGES_AROUND = 2;

/** A release faster than this pages in its direction, however short the drag. */
const FLING_POINTS_PER_SECOND = 400;

/**
 * The strip of day columns the calendar pages through. Each day has a slot
 * (a whole number of column widths from `origin`), and the strip slides to
 * the slot of the day in view.
 */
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

/**
 * The strip after the date in view or the day count was set from outside a
 * swipe (Today, a picked date, a link): the new date takes the old one's
 * slot, so the strip shows it without moving.
 */
export function jumpedStrip(
  strip: DayStrip,
  date: Temporal.PlainDate,
  count: number
): DayStrip {
  const slot = strip.origin.until(strip.date).days;
  return { center: date, count, date, origin: date.subtract({ days: slot }) };
}

/**
 * The slots to draw, in order: the page in view, the page being left, the
 * pages around the last one that came to rest, and today's page, so Today
 * has nothing to draw from however far away. `settled` trails `strip` (it is
 * the deferred copy), so a jump draws the page in view at once, keeps the
 * days already drawn, and its own neighbours follow. `kept` is the day of a
 * block being dragged, which is drawn in its own day however far the drag
 * has paged from it; its whole page is kept, so a bar over several of the
 * page's days stays as it is.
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
 * on: -1, 0 or 1. `pages` is how far the strip has been dragged from there
 * and `pointsPerSecond` how fast it was moving (positive toward later
 * days). A fling goes to the next page boundary in its direction, as a
 * native paging scroll does; a slow release goes to the nearest.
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
