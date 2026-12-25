import { itemKey } from "@kompose/state/agenda-rows";
import { commandBarTaskOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import type { ItemsByDay } from "@kompose/state/day-items";
import { dayItemsInOrder, minutesFromMidnight } from "@kompose/state/day-items";
import { atom, useAtomValue } from "jotai";
import { memo, useMemo, useRef, useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { PIXELS_PER_HOUR } from "../constants";
import { DayItemRow } from "../day-item-row";
import type { TimedRow } from "../event-position";
import { blockStyle, layoutBlocks } from "../event-position";
import { GoogleCalendarEvent } from "../events/google-event";
import { TaskEvent } from "../events/task-event";
import { WorkoutEvent } from "../events/workout-event";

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
  const { blocks, front } = useMemo(() => {
    const rows = dayItemsInOrder(day, pinned ?? items).filter(
      (row): row is TimedRow => "segmentStart" in row.item
    );
    const { visible, overflow } = layoutBlocks(
      rows,
      maxColumns,
      pinned ? items.timed : undefined
    );
    // Tab through the day's appointments and counts in time order.
    return {
      blocks: [...visible, ...overflow].sort((a, b) => a.start - b.start),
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
        block.row.type === "task" &&
        block.row.item.task.id === request.taskId
    )
      ? request.taskId
      : undefined;
  const nowTopAtom = useMemo(
    () =>
      atom((get) => {
        const now = get(nowZonedDateTimeAtom);
        return now.toPlainDate().toString() === day
          ? (minutesFromMidnight(now) * PIXELS_PER_HOUR) / 60
          : null;
      }),
    [day]
  );
  const nowTop = useAtomValue(nowTopAtom);
  return blocks.map((block) => {
    if ("rows" in block) {
      return (
        <MoreBlocks
          key={block.start}
          {...block}
          editing={!!pinned}
          requestedTask={requestedTask}
          zIndex={front + 1}
        />
      );
    }
    const { id, layout, row } = block;
    const style = blockStyle(layout, row.item, front);
    const isOnNow =
      nowTop !== null &&
      nowTop >= style.top &&
      nowTop <= style.top + style.height;
    return (
      <div
        className="pointer-events-auto absolute z-(--block-z) rounded-md has-[:focus-visible]:z-(--front-z) has-[[aria-expanded=true]]:z-(--front-z) has-[[data-state=open]]:z-(--front-z)"
        data-on-now={isOnNow || undefined}
        key={id}
        style={
          isOnNow
            ? ({
                ...style,
                "--now-top": `${nowTop - style.top}px`,
              } as typeof style)
            : style
        }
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
  editing,
  start,
  end,
  rows,
  requestedTask,
}: {
  zIndex: number;
  editing: boolean;
  start: number;
  end: number;
  rows: TimedRow[];
  requestedTask?: string;
}) {
  const height = ((end - start) * PIXELS_PER_HOUR) / 60;
  // Leave the title line clear whenever the hidden interval has room.
  const offset = height >= 40 ? 20 : 0;
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const requested = rows.some(
    (row) => row.type === "task" && row.item.task.id === requestedTask
  );
  return (
    // The nested editor may refuse dismissal during a save. Closing this
    // list would unmount it and lose its draft if the request fails.
    <Popover
      onOpenChange={open && editing ? undefined : setOpen}
      open={open || requested}
    >
      <div
        className="pointer-events-none absolute -right-2"
        style={{
          zIndex,
          top: (start * PIXELS_PER_HOUR) / 60 + offset,
          height: Math.max(20, height - offset),
        }}
      >
        <PopoverTrigger asChild>
          <button
            aria-label={`Show ${rows.length} more overlapping ${rows.length === 1 ? "item" : "items"}`}
            className="focus-visible:outline-ring pointer-events-auto sticky top-1 block h-5 min-w-6 cursor-pointer rounded-full bg-red-700 px-1 text-xs font-bold text-white tabular-nums shadow-sm ring-1 ring-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2"
            ref={trigger}
            type="button"
          >
            +{rows.length}
          </button>
        </PopoverTrigger>
      </div>
      <PopoverContent
        className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-16px)] gap-0 overflow-y-auto p-1"
        onOpenAutoFocus={() => {
          if (requested) {
            // The task editor scrolls its portaled row, outside the hours grid.
            trigger.current?.scrollIntoView({
              block: "center",
              inline: "nearest",
            });
            setOpen(true);
          }
        }}
      >
        {rows.map((row) => (
          <DayItemRow
            key={itemKey(row)}
            row={row}
            timeZone={row.item.start.timeZoneId}
          />
        ))}
      </PopoverContent>
    </Popover>
  );
}
