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

/** Whether a closed row counts some items of `days` (YYYY-MM-DD) as "+N more". */
export function allDayRowHides(
  days: string[],
  { allDay, allDayTasks }: Pick<ItemsByDay, "allDay" | "allDayTasks">
) {
  return days.some(
    (day) =>
      (allDay.get(day)?.length ?? 0) + (allDayTasks.get(day)?.length ?? 0) >
      MAX_ALL_DAY_LANES + 1
  );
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

/** An all-day item's days on one page, or some of them (`allDayLayout`). */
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
  /** By slot: how many of the day's items have no row. */
  hidden: Record<number, number>;
  /** By slot: the rows the day takes, for `allDayRowHeight`. */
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
  /** Every item has a row. */
  isOpen?: boolean;
  /** YYYY-MM-DD. */
  today: string;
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

/** By slot, the rows still free. */
type FreeRows = Map<number, Set<number>>;

/** How many of `days` days have the row free, from `slot` to the first without. */
function roomIn(free: FreeRows, lane: number, slot: number, days: number) {
  let room = 0;
  while (room < days && free.get(slot + room)?.has(lane)) {
    room += 1;
  }
  return room;
}

/** A bar no row has room for, on just the days that have one free. */
function partsOf<T extends AllDayItem>(bar: AllDayBar<T>, free: FreeRows) {
  const parts: AllDayBar<T>[] = [];
  const end = bar.slot + bar.days;
  let next = bar.slot;
  while (next < end) {
    const slot = next;
    // The row with room for the most of its days, so they stay one bar.
    const [part] = [...(free.get(slot) ?? [])]
      .map((lane) => ({ days: roomIn(free, lane, slot, end - slot), lane }))
      .sort((a, b) => b.days - a.days);
    const days = part?.days ?? 1;
    if (part) {
      parts.push({
        ...part,
        continuesAfter: bar.continuesAfter || slot + days < end,
        continuesBefore: bar.continuesBefore || slot > bar.slot,
        item: bar.item,
        slot,
      });
    }
    next += days;
  }
  return parts;
}

/** An event's days on the page, and one more for each side it goes on past. */
const reach = (bar: AllDayBar) =>
  bar.days + Number(bar.continuesBefore) + Number(bar.continuesAfter);

/**
 * With more items than a closed row shows, today's second row has its first
 * open task instead of another event of that day alone. Events come first, so
 * two of them would leave none of today's tasks in sight. An open row has it
 * there too, so opening it moves nothing.
 */
function showOpenTask<T extends AllDayItem>(
  bars: AllDayBar<T>[],
  { byDay, days, today }: Strip<T>
) {
  const slot = days.find(({ key }) => key === today)?.slot;
  const event = bars.find(
    (bar) =>
      bar.slot === slot &&
      bar.lane === MAX_ALL_DAY_LANES - 1 &&
      reach(bar) === 1 &&
      !("task" in bar.item)
  );
  const items = byDay.get(today) ?? [];
  const openTask = items.find(
    (item) => "task" in item && item.task.status !== "done"
  );
  if (event && openTask && items.length > MAX_ALL_DAY_LANES + 1) {
    const taskBar = bars.find(({ item }) => item === openTask);
    if (taskBar) {
      taskBar.item = event.item;
    }
    event.item = openTask;
  }
}

/**
 * One bar per item per page (`count` slots from `firstSlot`), in the first row
 * free on all of its days: the earlier, then the longer item first, then in
 * the order a day lists them, its events before its tasks. An item no row has
 * room for shows on those of its days that have one free.
 */
export function allDayLayout<T extends AllDayItem>(
  strip: Strip<T>
): AllDayLayout<T> {
  const free: FreeRows = new Map();
  const hidden: Record<number, number> = {};
  const rows: Record<number, number> = {};
  const itemsOn = (key: string) => strip.byDay.get(key)?.length ?? 0;
  const lanes = strip.isOpen
    ? Math.max(...strip.days.map(({ key }) => itemsOn(key)))
    : MAX_ALL_DAY_LANES + 1;
  for (const { key, slot } of strip.days) {
    const items = itemsOn(key);
    // The last row is an item's, or "+N more".
    const hasMore = items > lanes;
    const length = hasMore ? lanes - 1 : lanes;
    free.set(slot, new Set(Array.from({ length }, (_, lane) => lane)));
    hidden[slot] = items;
    rows[slot] = hasMore ? lanes : 0;
  }
  const bars: AllDayBar<T>[] = [];
  const place = (bar: AllDayBar<T>) => {
    for (let { slot } = bar; slot < bar.slot + bar.days; slot += 1) {
      free.get(slot)?.delete(bar.lane);
      hidden[slot] = (hidden[slot] ?? 0) - 1;
      rows[slot] = Math.max(rows[slot] ?? 0, bar.lane + 1);
    }
    bars.push(bar);
  };

  const split: AllDayBar<T>[] = [];
  for (const bar of pageBars(strip).sort(
    (a, b) => a.slot - b.slot || reach(b) - reach(a)
  )) {
    const lane = [...(free.get(bar.slot) ?? [])].find(
      (row) => roomIn(free, row, bar.slot, bar.days) === bar.days
    );
    if (lane === undefined) {
      split.push(bar);
    } else {
      place({ ...bar, lane });
    }
  }
  for (const bar of split) {
    for (const part of partsOf(bar, free)) {
      place(part);
    }
  }
  showOpenTask(bars, strip);
  return { bars: bars.sort((a, b) => a.slot - b.slot), hidden, rows };
}
