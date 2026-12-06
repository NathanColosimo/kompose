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

/** A key for a day's item, the same one in every list of it. */
export function itemKey(row: DayItem): string {
  if (row.type === "task") {
    return row.item.task.id;
  }
  return row.type === "workout"
    ? `workout-${row.item.id}`
    : eventKey(row.item.source);
}

/** The days the agenda lists to start with, and adds each time it lists more. */
export const AGENDA_PAGE_DAYS = 30;

/**
 * The agenda's rows for the `earlier` days before `start` and the `later`
 * days from it on: each day's heading and then its items. Days in a row
 * with nothing on them are one gap row, but for `start` and today, which
 * always have their heading. A gap's key is its last day, so the row stays
 * the same row when earlier days join it: the list keeps its place by the
 * row at its top when days are added above.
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
        ...dayItems.map((row) => ({
          ...row,
          day,
          key: `${dayKey}:${itemKey(row)}`,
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
