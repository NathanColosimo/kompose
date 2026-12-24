import type { Temporal } from "temporal-polyfill";
import type { DayItem, ItemsByDay } from "./day-items";
import { dayItemsInOrder, eventKey } from "./day-items";

/** A row of the agenda; `day` is the day it is under, or a gap's first day. */
export type AgendaRow = { day: Temporal.PlainDate; key: string } & (
  | { isEmpty: boolean; type: "day" }
  /** A run of days with nothing on them, through `last`. */
  | { last: Temporal.PlainDate; type: "gap" }
  | DayItem
);

export function itemKey(row: DayItem): string {
  if ("task" in row.item) {
    return row.item.task.id;
  }
  return row.type === "workout"
    ? `workout-${row.item.id}`
    : eventKey(row.item.source);
}

/**
 * Finds an item as it is now by its key and the day it was drawn on: that
 * day's part of it, or its first day's once it has left that day. An item is
 * kept where it was drawn while its editor is open, and an event's old copy
 * would save old times back.
 */
export function currentItems(items: ItemsByDay) {
  const current = new Map<string, Exclude<DayItem, { type: "workout" }>>();
  const days = Object.values(items).flatMap((byDay) => [...byDay.keys()]);
  for (const day of [...new Set(days)].sort()) {
    for (const row of dayItemsInOrder(day, items)) {
      if (row.type === "workout") {
        continue;
      }
      const key = itemKey(row);
      current.set(`${day} ${key}`, row);
      if (!current.has(key)) {
        current.set(key, row);
      }
    }
  }
  return (key: string, day: string) =>
    current.get(`${day} ${key}`) ?? current.get(key);
}

export const AGENDA_PAGE_DAYS = 30;

/**
 * A gap's key is its last day, so the row stays the same row when earlier
 * days join it: the list keeps its place by the row at its top.
 */
export function agendaRows({
  earlier,
  items,
  later,
  start,
  today,
}: {
  earlier: number;
  items: ItemsByDay;
  later: number;
  start: Temporal.PlainDate;
  today: Temporal.PlainDate;
}): AgendaRow[] {
  const rows: AgendaRow[] = [];
  for (let index = -earlier; index < later; index += 1) {
    const day = start.add({ days: index });
    const dayKey = day.toString();
    const dayItems = dayItemsInOrder(dayKey, items);
    const gap = rows.at(-1);
    if (dayItems.length > 0 || index === 0 || day.equals(today)) {
      rows.push(
        { day, isEmpty: dayItems.length === 0, key: dayKey, type: "day" },
        // Anchor the list to the place in the day. Following a ticked task
        // down the list scrolls its neighbour under the sticky heading.
        ...dayItems.map((row, position) => ({
          ...row,
          day,
          key: `${dayKey}:${position}`,
        }))
      );
    } else if (gap?.type === "gap") {
      rows[rows.length - 1] = { ...gap, key: `gap-${dayKey}`, last: day };
    } else {
      rows.push({ day, key: `gap-${dayKey}`, last: day, type: "gap" });
    }
  }
  return rows;
}
