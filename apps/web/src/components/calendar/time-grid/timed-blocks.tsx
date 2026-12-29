import { commandBarTaskOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import type { ItemsByDay } from "@kompose/state/day-items";
import { dayItemsInOrder, minutesFromMidnight } from "@kompose/state/day-items";
import { useAtomValue } from "jotai";
import { memo, useMemo, useRef, useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { bringIntoView, returnFocus } from "@/lib/popover-trigger";
import { PIXELS_PER_HOUR } from "../constants";
import { DayItemRow } from "../day-item-row";
import type { TimedRow } from "../event-position";
import { blockStyle, layoutBlocks } from "../event-position";
import { GoogleCalendarEvent } from "../events/google-event";
import { opensFromSearch, TaskEvent } from "../events/task-event";
import { WorkoutEvent } from "../events/workout-event";

function timedRows(day: string, items: ItemsByDay) {
  return dayItemsInOrder(day, items).filter(
    (row): row is TimedRow => "segmentStart" in row.item
  );
}

// An editor is portaled from its row. Adds each departed trigger back to
// `live` at its old coordinates, outside the layout of the blocks that are
// still here, and returns those rows, to be drawn hidden.
function keepTriggers(
  live: ReturnType<typeof layoutBlocks>,
  pinned: ReturnType<typeof layoutBlocks>
) {
  const hidden = new Set<TimedRow>();
  function keepMissing<T extends { id: string; row: TimedRow }>(
    current: T[],
    original: T[]
  ) {
    const ids = new Set(current.map(({ id }) => id));
    for (const block of original) {
      if (!ids.has(block.id)) {
        hidden.add(block.row);
        current.push(block);
      }
    }
  }
  keepMissing(live.visible, pinned.visible);
  for (const group of pinned.overflow) {
    const current = live.overflow.find(({ start }) => start === group.start);
    const rows = current?.rows ?? [];
    keepMissing(rows, group.rows);
    if (!current) {
      live.overflow.push({ ...group, rows });
    }
  }
  return hidden;
}

export const TimedBlocks = memo(function TimedBlocksInner({
  day,
  items,
  maxColumns,
  pinned,
}: {
  day: string;
  items: ItemsByDay;
  maxColumns: number;
  pinned?: ItemsByDay;
}) {
  const { blocks, front, hidden } = useMemo(() => {
    // Keep incoming calendar syncs from moving the editor into overflow,
    // but show the task edits made inside it.
    const current = pinned ? { ...pinned, tasks: items.tasks } : items;
    const rows = timedRows(day, current);
    const live = layoutBlocks(
      rows,
      maxColumns,
      pinned ? items.timed : undefined
    );
    let hiddenRows: Set<TimedRow> | undefined;
    if (pinned) {
      hiddenRows =
        pinned.tasks === items.tasks
          ? new Set()
          : keepTriggers(
              live,
              layoutBlocks(timedRows(day, pinned), maxColumns, items.timed)
            );
    }
    // Tab through the day's appointments and counts in time order.
    return {
      hidden: hiddenRows,
      blocks: [...live.visible, ...live.overflow].sort(
        (a, b) => a.start - b.start
      ),
      front: rows.length + 1,
    };
  }, [day, items, maxColumns, pinned]);
  // A task with a covered start can still have its own visible editor.
  const request = useAtomValue(commandBarTaskOpenRequestAtom);
  const requestedTask =
    request?.target === "calendar" &&
    request.date?.toString() === day &&
    !blocks.some(
      (block) =>
        "row" in block &&
        !hidden?.has(block.row) &&
        block.row.type === "task" &&
        block.row.item.task.id === request.taskId &&
        opensFromSearch(block.row.item)
    )
      ? request.taskId
      : undefined;
  return blocks.map((block) => {
    if ("rows" in block) {
      return (
        <MoreBlocks
          key={block.start}
          {...block}
          hidden={hidden}
          requestedTask={requestedTask}
          zIndex={front + 1}
        />
      );
    }
    const { id, layout, row } = block;
    return (
      <div
        className="pointer-events-auto absolute z-(--block-z) rounded-md has-[:focus-visible]:z-(--front-z) has-[[aria-expanded=true]]:z-(--front-z) has-[[data-state=open]]:z-(--front-z)"
        key={id}
        style={{
          ...blockStyle(layout, row.item, front),
          visibility: hidden?.has(row) ? "hidden" : undefined,
        }}
      >
        <TimedBlock
          from={layout.continuesFrom}
          row={row}
          uncoveredMinutes={layout.uncoveredMinutes}
        />
      </div>
    );
  });
});

/** A covered start resumes at the first free lane. Editing still uses the whole item. */
function TimedBlock({
  row,
  from,
  uncoveredMinutes,
}: {
  row: TimedRow;
  from: number | null;
  uncoveredMinutes: number;
}) {
  const { segmentStart } = row.item;
  const start =
    from === null
      ? segmentStart
      : segmentStart.add({ minutes: from - minutesFromMidnight(segmentStart) });
  switch (row.type) {
    case "event":
      return (
        <GoogleCalendarEvent
          {...row.item}
          segmentStart={start}
          uncoveredMinutes={uncoveredMinutes}
        />
      );
    case "task":
      return (
        <TaskEvent
          {...row.item}
          segmentStart={start}
          uncoveredMinutes={uncoveredMinutes}
        />
      );
    case "workout":
      return (
        <WorkoutEvent
          {...row.item}
          segmentStart={start}
          uncoveredMinutes={uncoveredMinutes}
        />
      );
    default:
      return row satisfies never;
  }
}

function MoreBlocks({
  zIndex,
  hidden,
  start,
  end,
  rows,
  requestedTask,
}: {
  zIndex: number;
  /** Rows kept only for their open editor. Set, even if empty, while one is open. */
  hidden?: Set<TimedRow>;
  start: number;
  end: number;
  rows: { id: string; row: TimedRow }[];
  requestedTask?: string;
}) {
  const height = ((end - start) * PIXELS_PER_HOUR) / 60;
  // Leave the title line clear whenever the hidden interval has room.
  const offset = height >= 40 ? 20 : 0;
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const current = rows.filter(({ row }) => !hidden?.has(row));
  const requested = current.some(
    ({ row }) =>
      row.type === "task" &&
      row.item.task.id === requestedTask &&
      opensFromSearch(row.item)
  );
  return (
    // The nested editor may refuse dismissal during a save. Closing this
    // list would unmount it and lose its draft if the request fails.
    <Popover
      onOpenChange={open && hidden ? undefined : setOpen}
      open={open || requested}
    >
      <div
        className="pointer-events-none absolute -right-2"
        style={{
          visibility: current.length ? undefined : "hidden",
          zIndex,
          top: (start * PIXELS_PER_HOUR) / 60 + offset,
          height: Math.max(20, height - offset),
        }}
      >
        <PopoverTrigger asChild>
          <button
            aria-label={`Show ${current.length} more overlapping ${current.length === 1 ? "item" : "items"}`}
            className="focus-visible:outline-ring pointer-events-auto sticky top-1 block h-5 min-w-6 cursor-pointer rounded-full bg-red-700 px-1 text-xs font-bold text-white tabular-nums shadow-sm ring-1 ring-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2"
            ref={trigger}
            type="button"
          >
            +{current.length}
          </button>
        </PopoverTrigger>
      </div>
      <PopoverContent
        className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-16px)] gap-0 overflow-y-auto p-1"
        data-over-page
        onCloseAutoFocus={(event) => returnFocus(event, trigger.current)}
        onOpenAutoFocus={() => {
          if (requested) {
            // The task editor scrolls its portaled row, outside the hours grid.
            bringIntoView(trigger.current);
            setOpen(true);
          }
        }}
        style={{ visibility: current.length ? undefined : "hidden" }}
      >
        {rows.map(({ id, row }) => (
          <div
            className={hidden?.has(row) ? "invisible absolute" : "contents"}
            key={id}
          >
            <DayItemRow row={row} timeZone={row.item.start.timeZoneId} />
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
