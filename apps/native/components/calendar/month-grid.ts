import { itemKey } from "@kompose/state/agenda-rows";
import type { DayItem, ItemsByDay } from "@kompose/state/day-items";
import { dayItemsInOrder } from "@kompose/state/day-items";
import { weekOf } from "@kompose/state/temporal-utils";
import { Temporal } from "temporal-polyfill";

/** Every month is drawn as six weeks, so each page is the same height. */
export const MONTH_WEEKS = 6;
const MAX_DAY_BARS = 3;
const MAX_DAY_DOTS = 3;
/** Two, so a second swipe that starts before the first has settled still finds its month drawn. */
const MONTHS_AROUND = 2;

export function monthsBetween(
  from: Temporal.PlainYearMonth,
  to: Temporal.PlainYearMonth
): number {
  return (to.year - from.year) * 12 + to.month - from.month;
}

export function monthGridWeeks(
  month: Temporal.PlainYearMonth
): Temporal.PlainDate[][] {
  const start = weekOf(month.toPlainDate({ day: 1 }));
  return Array.from({ length: MONTH_WEEKS }, (_week, week) =>
    Array.from({ length: 7 }, (_day, day) =>
      start.add({ days: week * 7 + day })
    )
  );
}

export function monthDate(
  month: Temporal.PlainYearMonth,
  today: Temporal.PlainDate
): Temporal.PlainDate {
  return today.toPlainYearMonth().equals(month)
    ? today
    : month.toPlainDate({ day: 1 });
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

export function nextPlannedDays(
  day: Temporal.PlainDate,
  items: ItemsByDay,
  count: number
): { day: Temporal.PlainDate; rows: DayItem[] }[] {
  const after = day.toString();
  const planned = new Set<string>();
  for (const byDay of Object.values(items)) {
    for (const [key, list] of byDay) {
      if (key > after && list.length > 0) {
        planned.add(key);
      }
    }
  }
  return [...planned]
    .sort()
    .slice(0, count)
    .map((key) => ({
      day: Temporal.PlainDate.from(key),
      rows: dayItemsInOrder(key, items),
    }));
}

export function lastLoadedDay(day: Temporal.PlainDate): Temporal.PlainDate {
  const { last } = monthsToLoad(day.toPlainYearMonth());
  return last.toPlainDate({ day: last.daysInMonth });
}

type MonthBar = Exclude<DayItem, { type: "workout" }>;

export interface WeekBar {
  bar: MonthBar;
  /** The column of its first day, 0 to 6. */
  column: number;
  continuesAfter: boolean;
  continuesBefore: boolean;
  /** How many days of the row it covers. */
  days: number;
  /** In the month before or after the page's own: dimmed. */
  isOutside: boolean;
  key: string;
  /** How many bars down from the day's number, from 0. */
  line: number;
}

interface WeekDay {
  count: number;
  /** Its first items: a dot each, while the weeks are drawn small. */
  dots: MonthBar[];
  /** How many of its items have no bar on this day. */
  more: number;
  /** The line the "+N" is on, under the day's last bar. */
  moreLine: number;
  /** How many lines of bars the day shows. */
  shownLines: number;
}

function firstDayKey({ item }: MonthBar): string {
  return ("date" in item ? item.date : item.start.toPlainDate()).toString();
}

function dayBars(
  day: Temporal.PlainDate,
  items: ItemsByDay
): Map<string, MonthBar> {
  return new Map(
    dayItemsInOrder(day.toString(), items)
      .filter((item): item is MonthBar => item.type !== "workout")
      .map((bar) => [itemKey(bar), bar])
  );
}

/** Lines go to the items that start first, then run longest, then in the agenda's order. */
function weekLines(byColumn: Map<string, MonthBar>[]) {
  const found = new Map<
    string,
    { bar: MonthBar; first: number; last: number; order: number }
  >();
  byColumn.forEach((dayItems, column) => {
    let order = 0;
    for (const [key, bar] of dayItems) {
      const item = found.get(key);
      if (item) {
        item.last = column;
      } else {
        found.set(key, { bar, first: column, last: column, order });
      }
      order += 1;
    }
  });
  const placed = [...found.entries()]
    .map(([key, item]) => ({ ...item, key, line: 0 }))
    .sort(
      (a, b) =>
        a.first - b.first ||
        b.last - b.first - (a.last - a.first) ||
        a.order - b.order
    );

  /** The column after the last one taken on each line. */
  const freeFrom: number[] = [];
  for (const item of placed) {
    // Items are placed in the order they start, so a line is free on all
    // of an item's days when it is free on the first.
    while ((freeFrom[item.line] ?? 0) > item.first) {
      item.line += 1;
    }
    freeFrom[item.line] = item.last + 1;
  }
  return placed;
}

/**
 * `lines` is how many bars a cell has room for; a day with more gives its
 * last line to the "+N". A bar is cut where the page's `month` ends.
 * Workouts are not counted: they are loaded for one month only.
 */
export function weekBars(
  week: Temporal.PlainDate[],
  items: ItemsByDay,
  lines: number,
  month: Temporal.PlainYearMonth
): { bars: WeekBar[]; days: WeekDay[] } {
  const byColumn = week.map((day) => dayBars(day, items));
  const saturday = week.at(-1);
  // The day after the row, to know which items run on past it.
  byColumn.push(
    saturday ? dayBars(saturday.add({ days: 1 }), items) : new Map()
  );
  const placed = weekLines(byColumn.slice(0, week.length));

  const room = Math.min(MAX_DAY_BARS, lines);
  const bars: WeekBar[] = [];
  const days: WeekDay[] = week.map((_, column) => {
    const lineCount = Math.max(
      0,
      ...placed
        .filter((item) => item.first <= column && column <= item.last)
        .map((item) => item.line + 1)
    );
    return {
      count: 0,
      dots: [...(byColumn[column]?.values() ?? [])].slice(0, MAX_DAY_DOTS),
      more: 0,
      moreLine: 0,
      shownLines: lineCount <= room ? room : Math.min(room, lines - 1),
    };
  });
  for (const { bar, first, key, last, line } of placed) {
    let open: WeekBar | undefined;
    for (let column = first; column <= last; column += 1) {
      const day = days[column];
      const date = week[column];
      if (!(day && date)) {
        continue;
      }
      day.count += 1;
      if (line >= day.shownLines) {
        day.more += 1;
        open = undefined;
        continue;
      }
      day.moreLine = Math.max(day.moreLine, line + 1);
      const isOutside = date.month !== month.month;
      if (open?.isOutside !== isOutside) {
        open = {
          bar,
          column,
          continuesAfter: false,
          continuesBefore: firstDayKey(bar) < date.toString(),
          days: 0,
          isOutside,
          key: `${key}-${column}`,
          line,
        };
        bars.push(open);
      }
      open.days += 1;
      open.continuesAfter = byColumn[column + 1]?.has(key) ?? false;
    }
  }
  return { bars, days };
}
