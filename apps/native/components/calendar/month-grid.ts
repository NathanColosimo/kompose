import type { Temporal } from "temporal-polyfill";
import type { DayItem, ItemsByDay } from "./day-items";
import { dayItemsInOrder, eventKey } from "./day-items";

/** Every month is drawn as six weeks, so each page is the same height. */
export const MONTH_WEEKS = 6;
/**
 * Weeks start on Sunday (7), in the Month view and wherever a day is picked
 * from a month. Hermes has no `Intl.Locale` to ask for the region's first
 * weekday.
 */
export const WEEK_START = 7;
/** The most bars a day shows before "+N". */
const MAX_DAY_BARS = 3;
/** The most dots a day shows while its week is drawn small. */
const MAX_DAY_DOTS = 3;
/**
 * Months kept drawn on each side of the one in view. Two, so a second swipe
 * that starts before the first has settled still finds its month drawn.
 */
const MONTHS_AROUND = 2;

/** Whole months from `from` to `to`; negative when `to` is earlier. */
export function monthsBetween(
  from: Temporal.PlainYearMonth,
  to: Temporal.PlainYearMonth
): number {
  return (to.year - from.year) * 12 + to.month - from.month;
}

/**
 * The days of a month's page, in rows of seven: whole weeks from the week
 * the 1st is in. `weekStart` is the weekday a week starts on, 1 for Monday
 * to 7 for Sunday.
 */
export function monthGridWeeks(
  month: Temporal.PlainYearMonth,
  weekStart: number
): Temporal.PlainDate[][] {
  const first = month.toPlainDate({ day: 1 });
  const start = first.subtract({ days: (first.dayOfWeek - weekStart + 7) % 7 });
  return Array.from({ length: MONTH_WEEKS }, (_week, week) =>
    Array.from({ length: 7 }, (_day, day) =>
      start.add({ days: week * 7 + day })
    )
  );
}

/**
 * The day the calendar is on after paging to `month`: today in this month,
 * the 1st in any other. The day views open there.
 */
export function monthDate(
  month: Temporal.PlainYearMonth,
  today: Temporal.PlainDate
): Temporal.PlainDate {
  return today.toPlainYearMonth().equals(month)
    ? today
    : month.toPlainDate({ day: 1 });
}

/**
 * The strip of month pages the Month view slides through, as `DayStrip` is
 * for days: each month has a slot, a whole number of page widths from
 * `origin`.
 */
export interface MonthStrip {
  /** The month whose neighbours are drawn. */
  center: Temporal.PlainYearMonth;
  /** The month in view, or being slid to. */
  month: Temporal.PlainYearMonth;
  /** The month at slot 0. */
  origin: Temporal.PlainYearMonth;
}

/**
 * The strip after the month was set from outside a swipe (Today, a picked
 * date): the new month takes the old one's slot, so the strip shows it
 * without moving.
 */
export function jumpedMonthStrip(
  strip: MonthStrip,
  month: Temporal.PlainYearMonth
): MonthStrip {
  const slot = monthsBetween(strip.origin, strip.month);
  return { center: month, month, origin: month.subtract({ months: slot }) };
}

/**
 * The slots to draw, in order: the month in view, the month being left, and
 * the months around the last one that came to rest. `settled` trails `strip`
 * (it is the deferred copy), so the month in view is drawn first and its
 * neighbours follow.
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

/** The first and last months the drawn pages need events for. */
export function monthsToLoad(month: Temporal.PlainYearMonth) {
  return {
    first: month.subtract({ months: MONTHS_AROUND }),
    last: month.add({ months: MONTHS_AROUND }),
  };
}

/** An event or a scheduled task on the month grid. */
export type MonthBar = Exclude<DayItem, { type: "workout" }>;

/** A bar of a week's row: an item over the days of the row it is drawn on. */
export interface WeekBar {
  bar: MonthBar;
  /** The column of its first day, 0 to 6. */
  column: number;
  /** Whether the item runs on after this bar's last day. */
  continuesAfter: boolean;
  /** Whether the item began before this bar's first day. */
  continuesBefore: boolean;
  /** How many days of the row it covers. */
  days: number;
  /** In the month before or after the page's own: dimmed. */
  isOutside: boolean;
  key: string;
  /** How many bars down from the day's number, from 0. */
  line: number;
}

/** A day of a week's row: how much is on it, and what its "+N" says. */
interface WeekDay {
  count: number;
  /**
   * Its first items, in the agenda's order: a dot each, for the day while
   * the weeks are drawn small over a day's list.
   */
  dots: MonthBar[];
  /** How many of them have no bar on this day. */
  more: number;
  /** The line the "+N" is on, under the day's last bar. */
  moreLine: number;
  /** How many lines of bars the day shows. */
  shownLines: number;
}

export function barKey(bar: MonthBar): string {
  return bar.type === "task" ? bar.item.task.id : eventKey(bar.item.source);
}

/** The day `bar`'s item starts on, as YYYY-MM-DD. */
function firstDayKey({ item, type }: MonthBar): string {
  return (type === "allDay" ? item.date : item.start.toPlainDate()).toString();
}

/** A day's events and scheduled tasks by key, in the agenda's order. */
function dayBars(
  day: Temporal.PlainDate,
  items: ItemsByDay
): Map<string, MonthBar> {
  return new Map(
    dayItemsInOrder(day.toString(), items)
      .filter((item): item is MonthBar => item.type !== "workout")
      .map((bar) => [barKey(bar), bar])
  );
}

/**
 * Each item of a week's row with its first and last columns (an item's
 * days are in a row) and its line: the first one free on all of its days,
 * the items that start first and run longest taking theirs first, then in
 * the agenda's order (all-day, then by time).
 */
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
 * What a week's row shows: a bar for each event and scheduled task, and a
 * "+N" on a day with more than it has room for. An item on several days of
 * the row is one bar across them, on the same line each day, so the bars
 * under it line up; one that runs past the row's end goes on in the next
 * row.
 *
 * `lines` is how many bars a cell has room for. A day shows up to three
 * lines of bars; when it has more than that, or more than its room, its
 * last line is the "+N" and the bars on that line and below are left out
 * on that day. A bar is also cut where the page's `month` ends, and its
 * part outside is dimmed with its days. Workouts are not counted: they are
 * records, loaded for one month only.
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
