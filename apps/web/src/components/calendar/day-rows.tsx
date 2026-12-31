import { dayRowKey } from "@kompose/state/agenda-rows";
import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import type { DayItem, ItemsByDay } from "@kompose/state/day-items";
import { dayItemsInOrder } from "@kompose/state/day-items";
import { useAtomValue } from "jotai";
import { Fragment, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { formatTime } from "@/lib/temporal-utils";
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

/**
 * A day's rows, in the agenda and in the month's list. Today's have the time
 * now between what has begun and the rest.
 */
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
  const now = useAtomValue(nowZonedDateTimeAtom);
  const nowLine = day.equals(now.toPlainDate()) ? (
    <li className="flex scroll-mb-[20vh] items-center gap-2 px-3" data-now>
      <span className="bg-now text-now-foreground rounded-full px-1.5 text-[11px] leading-4 font-medium tabular-nums">
        {formatTime(now)}
      </span>
      <span aria-hidden className="bg-now h-0.5 flex-1" />
    </li>
  ) : null;
  const next = rows.find(
    ({ item }) =>
      "segmentStart" in item &&
      Temporal.ZonedDateTime.compare(item.segmentStart, now) > 0
  );
  return (
    <ul className="relative py-1">
      {rows.map((row) => {
        const key = dayRowKey(row, rows);
        const hasLeft = left.some((other) => other.row.item === row.item);
        return (
          <Fragment key={key}>
            {row === next ? nowLine : null}
            <li className={hasLeft ? "invisible absolute w-full" : undefined}>
              <GridEditContext value={() => keepRow(day.toString(), key, row)}>
                <DayItemRow row={row} timeZone={timeZone} />
              </GridEditContext>
            </li>
          </Fragment>
        );
      })}
      {next ? null : nowLine}
    </ul>
  );
}
