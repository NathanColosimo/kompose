import type { Temporal } from "temporal-polyfill";
import type { AllDayGoogleEvent, ByDay } from "./day-items";
import { eventKey } from "./day-items";

/** All-day lanes shown before "+N more". */
export const MAX_ALL_DAY_LANES = 2;
/** An all-day bar's height, before the text scale. */
export const ALL_DAY_BAR_PT = 20;
export const ALL_DAY_GAP_PT = 4;
export const ALL_DAY_MORE_PT = 14;

/**
 * The all-day row's height for the most rows any day in view needs (see
 * `AllDayLayout.rows`): its padding, each bar, and the "+N more" line
 * (`scale` is the text scale).
 */
export function allDayRowHeight(rows: number, scale: number): number {
  "worklet";
  const bars = Math.min(rows, MAX_ALL_DAY_LANES);
  const lines =
    bars * ALL_DAY_BAR_PT * scale +
    (rows > MAX_ALL_DAY_LANES ? ALL_DAY_MORE_PT * scale : 0);
  const gaps =
    Math.max(0, bars - 1 + (rows > MAX_ALL_DAY_LANES ? 1 : 0)) * ALL_DAY_GAP_PT;
  return Math.max(28, 2 * ALL_DAY_GAP_PT + lines + gaps);
}

/** An all-day event's part on one page: one bar over the days it covers there. */
export interface AllDayBar {
  /** Whether the event goes on after this bar's last day. */
  continuesAfter: boolean;
  /** Whether the event began before this bar's first day. */
  continuesBefore: boolean;
  /** How many days it covers. */
  days: number;
  item: AllDayGoogleEvent;
  /** Its row, from 0. Rows from `MAX_ALL_DAY_LANES` on are not drawn. */
  lane: number;
  /** The slot of its first day. */
  slot: number;
}

export interface AllDayLayout {
  bars: AllDayBar[];
  /** By slot: how many of the day's events have no row. */
  hidden: Record<number, number>;
  /** By slot: the rows the day's bars reach down to, for `allDayRowHeight`. */
  rows: Record<number, number>;
}

interface StripDay {
  date: Temporal.PlainDate;
  /** YYYY-MM-DD. */
  key: string;
  slot: number;
}

function isOn(
  byDay: ByDay<AllDayGoogleEvent>,
  day: Temporal.PlainDate,
  key: string
) {
  return (byDay.get(day.toString()) ?? []).some(
    (item) => eventKey(item.source) === key
  );
}

interface Strip {
  byDay: ByDay<AllDayGoogleEvent>;
  /** Days on a page. */
  count: number;
  /** The drawn days, in slot order. */
  days: StripDay[];
  /** The slot of a page's first day. */
  firstSlot: number;
}

/** Each event's run of days on each page, as a bar in row 0. */
function pageBars({ byDay, count, days, firstSlot }: Strip): AllDayBar[] {
  const bars: AllDayBar[] = [];
  // The bar each event has on the page being read.
  const open = new Map<string, AllDayBar>();
  let openPage: number | null = null;
  for (const day of days) {
    const page = Math.floor((day.slot - firstSlot) / count);
    if (page !== openPage) {
      open.clear();
      openPage = page;
    }
    for (const item of byDay.get(day.key) ?? []) {
      const key = eventKey(item.source);
      const continuesAfter = isOn(byDay, day.date.add({ days: 1 }), key);
      const bar = open.get(key);
      if (bar && bar.slot + bar.days === day.slot) {
        bar.days += 1;
        bar.continuesAfter = continuesAfter;
        continue;
      }
      const started = {
        continuesAfter,
        continuesBefore: isOn(byDay, day.date.subtract({ days: 1 }), key),
        days: 1,
        item,
        lane: 0,
        slot: day.slot,
      };
      open.set(key, started);
      bars.push(started);
    }
  }
  return bars;
}

/**
 * The all-day events of the drawn days as bars. An event over several days
 * is one bar on each page, across the days it covers there, so each page
 * shows its title once and a page is whole while the strip slides. Pages
 * are `count` slots, starting from `firstSlot`. On a page a bar takes the
 * first row free on all of its days, the earlier and then the longer event
 * first.
 */
export function allDayLayout(strip: Strip): AllDayLayout {
  const taken = new Map<number, Set<number>>();
  const hidden: Record<number, number> = {};
  const rows: Record<number, number> = {};
  for (const day of strip.days) {
    hidden[day.slot] = 0;
    rows[day.slot] = 0;
  }
  // An event's days on the page, and one more for each side it goes on past.
  const reach = (bar: AllDayBar) =>
    bar.days + Number(bar.continuesBefore) + Number(bar.continuesAfter);
  const bars = pageBars(strip).sort(
    (a, b) => a.slot - b.slot || reach(b) - reach(a)
  );
  for (const bar of bars) {
    const slots = Array.from({ length: bar.days }, (_, day) => bar.slot + day);
    while (slots.some((slot) => taken.get(slot)?.has(bar.lane))) {
      bar.lane += 1;
    }
    for (const slot of slots) {
      taken.set(slot, (taken.get(slot) ?? new Set()).add(bar.lane));
      if (bar.lane >= MAX_ALL_DAY_LANES) {
        hidden[slot] = (hidden[slot] ?? 0) + 1;
      }
      rows[slot] = Math.max(rows[slot] ?? 0, bar.lane + 1);
    }
  }
  return { bars, hidden, rows };
}
