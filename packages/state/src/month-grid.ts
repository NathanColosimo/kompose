import { Temporal } from "temporal-polyfill";
import { itemKey } from "./agenda-rows";
import type { ByDay, DayItem, ItemsByDay } from "./day-items";
import { dayItemsInOrder } from "./day-items";
import { weekOf } from "./temporal-utils";

/** Every month is drawn as six weeks, so each month is the same height. */
export const MONTH_WEEKS = 6;
const MAX_DAY_DOTS = 3;

type Week = [Temporal.PlainDate, ...Temporal.PlainDate[]];

function weekFrom(first: Temporal.PlainDate): Week {
  return [
    first,
    ...Array.from({ length: 6 }, (_day, day) => first.add({ days: day + 1 })),
  ];
}

export function monthGridWeeks(
  month: Temporal.PlainYearMonth
): [Week, ...Week[]] {
  const start = weekOf(month.toPlainDate({ day: 1 }));
  return [
    weekFrom(start),
    ...Array.from({ length: MONTH_WEEKS - 1 }, (_week, week) =>
      weekFrom(start.add({ weeks: week + 1 }))
    ),
  ];
}

/** The day a month opens on: today in this month, else the 1st. */
export function monthDate(
  month: Temporal.PlainYearMonth,
  today: Temporal.PlainDate
): Temporal.PlainDate {
  return today.toPlainYearMonth().equals(month)
    ? today
    : month.toPlainDate({ day: 1 });
}

export function nextPlannedDays(
  day: Temporal.PlainDate,
  items: ItemsByDay,
  count: number
): { day: Temporal.PlainDate; rows: DayItem[] }[] {
  const after = day.toString();
  const planned = new Set<string>();
  for (const byDay of Object.values<ByDay<unknown>>({ ...items })) {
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
  date: Temporal.PlainDate;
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
    { bar: MonthBar; first: number; last: number }
  >();
  for (const [column, dayItems] of byColumn.entries()) {
    for (const [key, bar] of dayItems) {
      const item = found.get(key);
      if (item) {
        item.last = column;
      } else {
        found.set(key, { bar, first: column, last: column });
      }
    }
  }
  const placed = [...found.entries()]
    .map(([key, item]) => ({ ...item, key, line: 0 }))
    .sort((a, b) => a.first - b.first || b.last - a.last);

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
    saturday
      ? dayBars(saturday.add({ days: 1 }), items)
      : new Map<string, MonthBar>()
  );
  const visible = byColumn.slice(0, week.length);
  const placed = weekLines(visible);

  const bars: WeekBar[] = [];
  const days: WeekDay[] = week.map((date, column) => {
    const lineCount = Math.max(
      0,
      ...placed
        .filter((item) => item.first <= column && column <= item.last)
        .map((item) => item.line + 1)
    );
    return {
      count: 0,
      date,
      dots: [...(visible[column]?.values() ?? [])].slice(0, MAX_DAY_DOTS),
      more: 0,
      moreLine: 0,
      shownLines: lineCount <= lines ? lines : lines - 1,
    };
  });
  for (const { bar, first, key, last, line } of placed) {
    let open: WeekBar | undefined;
    for (let column = first; column <= last; column += 1) {
      const day = days[column];
      if (!day) {
        continue;
      }
      const { date } = day;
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
