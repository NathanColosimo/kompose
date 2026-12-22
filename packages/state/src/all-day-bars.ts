import type { Temporal } from "temporal-polyfill";
import type { AllDayItem, ByDay, ItemsByDay } from "./day-items";
import { allDayKey } from "./day-items";

/** All-day lanes shown before "+N more", or before a third if that's all. */
export const MAX_ALL_DAY_LANES = 2;

/** What the all-day row shows each day: its events, then its tasks. */
export function allDayRowItems({
  allDay,
  allDayTasks,
}: Pick<ItemsByDay, "allDay" | "allDayTasks">): ByDay<AllDayItem> {
  const byDay: ByDay<AllDayItem> = new Map(allDay);
  for (const [day, tasks] of allDayTasks) {
    byDay.set(day, [...(byDay.get(day) ?? []), ...tasks]);
  }
  return byDay;
}

/** The row's label for what it shows on `days` (YYYY-MM-DD). */
export function allDayRowLabel(
  days: string[],
  { allDay, allDayTasks }: Pick<ItemsByDay, "allDay" | "allDayTasks">
) {
  if (!days.some((day) => allDayTasks.has(day))) {
    return "All day";
  }
  return days.some((day) => allDay.has(day)) ? "All day\n+ tasks" : "Tasks";
}

/** An all-day item's part on one page: one bar over the days it covers there. */
interface AllDayBar<T extends AllDayItem = AllDayItem> {
  continuesAfter: boolean;
  continuesBefore: boolean;
  days: number;
  item: T;
  /** Its row, from 0. */
  lane: number;
  /** The slot of its first day. */
  slot: number;
}

export interface AllDayLayout<T extends AllDayItem = AllDayItem> {
  /** Those that have a row. */
  bars: AllDayBar<T>[];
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

function isOn(byDay: ByDay<AllDayItem>, day: Temporal.PlainDate, key: string) {
  return (byDay.get(day.toString()) ?? []).some(
    (item) => allDayKey(item) === key
  );
}

interface Strip<T extends AllDayItem> {
  byDay: ByDay<T>;
  /** Days on a page. */
  count: number;
  /** The drawn days, in slot order. */
  days: StripDay[];
  /** The slot of a page's first day. */
  firstSlot: number;
}

/** Each item's run of days on each page, as a bar in row 0. */
function pageBars<T extends AllDayItem>({
  byDay,
  count,
  days,
  firstSlot,
}: Strip<T>): AllDayBar<T>[] {
  const bars: AllDayBar<T>[] = [];
  // The bar each event has on the page being read.
  const open = new Map<string, AllDayBar<T>>();
  let openPage: number | null = null;
  for (const day of days) {
    const page = Math.floor((day.slot - firstSlot) / count);
    if (page !== openPage) {
      open.clear();
      openPage = page;
    }
    for (const item of byDay.get(day.key) ?? []) {
      const key = allDayKey(item);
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
 * One bar per item per page (`count` slots from `firstSlot`). A bar takes
 * the first row free on all of its days: the earlier, then the longer item
 * first, then in the order a day lists them, its events before its tasks.
 */
export function allDayLayout<T extends AllDayItem>(
  strip: Strip<T>
): AllDayLayout<T> {
  const taken = new Map<number, Set<number>>();
  const hidden: Record<number, number> = {};
  const rows: Record<number, number> = {};
  for (const day of strip.days) {
    hidden[day.slot] = 0;
    rows[day.slot] = 0;
  }
  // An event's days on the page, and one more for each side it goes on past.
  const reach = (bar: AllDayBar<T>) =>
    bar.days + Number(bar.continuesBefore) + Number(bar.continuesAfter);
  const bars = pageBars(strip).sort(
    (a, b) => a.slot - b.slot || reach(b) - reach(a)
  );
  const slotsOf = (bar: AllDayBar<T>) =>
    Array.from({ length: bar.days }, (_, day) => bar.slot + day);
  for (const bar of bars) {
    const slots = slotsOf(bar);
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
  const drawn = bars.filter(
    (bar) =>
      bar.lane < MAX_ALL_DAY_LANES ||
      // A day's only hidden item goes where "+1 more" would.
      slotsOf(bar).every((slot) => hidden[slot] === 1)
  );
  for (const bar of drawn) {
    if (bar.lane === MAX_ALL_DAY_LANES) {
      for (const slot of slotsOf(bar)) {
        hidden[slot] = 0;
      }
    }
  }
  return { bars: drawn, hidden, rows };
}
