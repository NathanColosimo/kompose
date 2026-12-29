import { dayRowKey } from "@kompose/state/agenda-rows";
import type { DayItem, ItemsByDay } from "@kompose/state/day-items";
import { dayItemsInOrder } from "@kompose/state/day-items";
import { useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { DayItemRow } from "./day-item-row";
import { GridEditContext } from "./time-grid/grid-edit";

interface OpenRow {
  day: string;
  /** Its place among the day's rows of its type. */
  index: number;
  key: string;
  row: DayItem;
}

const LISTS = {
  allDay: "allDay",
  allDayTask: "allDayTasks",
  event: "timed",
  task: "tasks",
  workout: "workouts",
} as const satisfies Record<DayItem["type"], keyof ItemsByDay>;

/**
 * An editor is part of its row and would go with it. So while one is open, its
 * row stays in `shown` when its item leaves the day (`left`, not drawn).
 */
export function useOpenRows(items: ItemsByDay) {
  const [open, setOpen] = useState<OpenRow[]>([]);
  const left = open.filter(({ day, key }) => {
    const rows = dayItemsInOrder(day, items);
    return rows.every((row) => dayRowKey(row, rows) !== key);
  });
  let shown = items;
  for (const { day, index, row } of left) {
    const list = LISTS[row.type];
    const rows = shown[list].get(day) ?? [];
    shown = {
      ...shown,
      [list]: new Map<string, unknown[]>(shown[list]).set(day, [
        ...rows.slice(0, index),
        row.item,
        ...rows.slice(index),
      ]),
    };
  }
  const keepRow = (day: string, key: string, row: DayItem) => {
    const rows: DayItem["item"][] = items[LISTS[row.type]].get(day) ?? [];
    const opened = { day, index: rows.indexOf(row.item), key, row };
    setOpen((current) => [...current, opened]);
    return () =>
      setOpen((current) => current.filter((other) => other !== opened));
  };
  return { keepRow, left, shown };
}

/** A day's rows, in the agenda and in the month's list. */
export function DayRows({
  day,
  keepRow,
  left,
  rows,
  timeZone,
}: Pick<ReturnType<typeof useOpenRows>, "keepRow" | "left"> & {
  day: Temporal.PlainDate;
  rows: DayItem[];
  timeZone: string;
}) {
  return (
    <ul className="relative py-1">
      {rows.map((row) => {
        const key = dayRowKey(row, rows);
        const hasLeft = left.some((other) => other.row.item === row.item);
        return (
          <li
            className={hasLeft ? "invisible absolute w-full" : undefined}
            key={key}
          >
            <GridEditContext value={() => keepRow(day.toString(), key, row)}>
              <DayItemRow row={row} timeZone={timeZone} />
            </GridEditContext>
          </li>
        );
      })}
    </ul>
  );
}
