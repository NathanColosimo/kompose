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

/** Within a day, keep a task's editor through a split or last deletion.
 * Across days (month bars), each block always needs its own identity. */
export function itemKey(row: DayItem, dayRows?: readonly DayItem[]): string {
  if (row.type === "task" && row.item.block) {
    const { task, block } = row.item;
    const first = dayRows?.find(
      (other) => other.type === "task" && other.item.task.id === task.id
    );
    return row === first ? task.id : block.id;
  }
  if ("task" in row.item) {
    return row.item.task.id;
  }
  return row.type === "workout"
    ? `workout-${row.item.id}`
    : eventKey(row.item.source);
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
