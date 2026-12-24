"use client";

import { useDraggable, useDroppable } from "@dnd-kit/core";
import type { Task } from "@kompose/api/routers/task/contract";
import { resolveGoogleEventColors } from "@kompose/google-cal/colors";
import { itemKey } from "@kompose/state/agenda-rows";
import {
  allDayLayout,
  allDayRowItems,
  MAX_ALL_DAY_LANES,
} from "@kompose/state/all-day-bars";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import type { AllDayItem, DayItem, ItemsByDay } from "@kompose/state/day-items";
import { allDayKey, currentEvents, eventKey } from "@kompose/state/day-items";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { useAtom, useAtomValue } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { TaskActionMenu } from "@/components/task-form/task-action-menu";
import { TaskEditPopover } from "@/components/task-form/task-edit-popover";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { zonedDateTimeToDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { DayItemRow } from "./day-item-row";
import { ownPresses } from "./dnd/helpers";
import { googleItemKey, useIsItemMoving } from "./dnd/moving-item";
import type { DragData } from "./dnd/types";
import type { EventListItem } from "./event-list-row";
import { eventRange } from "./event-list-row";
import { eventColor } from "./events/block-content";
import { EventEditPopover } from "./events/event-edit-popover";
import { taskSurface } from "./events/task-event";
import { COLUMN_FREE_STRIP } from "./time-grid/day-column";

/**
 * The row's height with today in it, for the next time it opens: the hours
 * then start where they stay. At first that of three lanes.
 */
const keptHeightAtom = atomWithStorage("all-day-row-height", 85, undefined, {
  getOnInit: true,
});

/**
 * Hidden while the first events load, which come before the tasks and would
 * move them. After 3 seconds the tasks don't wait any longer.
 */
export const WAITS_FOR_EVENTS = "animate-[appears_200ms_3s_backwards]";

/**
 * The all-day events of the days shown, and the tasks with no time: one bar
 * per item across its days, in two lanes, and per day a third or "+N more".
 * Every loaded day goes into the layout, not only those shown, so a bar
 * knows when its event goes on past the first or last day.
 */
export function AllDayRow({
  days,
  isOpening,
  items,
  pinned,
  timeZone,
}: {
  days: Temporal.PlainDate[];
  /** Its first events haven't all come in yet. */
  isOpening: boolean;
  items: ItemsByDay;
  /** What the row was drawn from when an editor in it opened. */
  pinned?: ItemsByDay;
  timeZone: string;
}) {
  const byDay = useMemo(() => allDayRowItems(pinned ?? items), [items, pinned]);
  const today = useAtomValue(todayPlainDateAtom);
  const { bars, hidden } = useMemo(
    () =>
      allDayLayout({
        byDay,
        count: days.length,
        days: days.map((date, slot) => ({ date, key: date.toString(), slot })),
        firstSlot: 0,
        today: today.toString(),
      }),
    [byDay, days, today]
  );
  const rowRef = useRef<HTMLDivElement>(null);
  const [keptHeight, keepHeight] = useAtom(keptHeightAtom);
  const showsToday = days.some((day) => day.equals(today));
  // biome-ignore lint/correctness/useExhaustiveDependencies: the bars make it as high as it is
  useLayoutEffect(() => {
    if (rowRef.current && showsToday && !isOpening) {
      keepHeight(rowRef.current.offsetHeight);
    }
  }, [bars, isOpening, keepHeight, showsToday]);
  const live = pinned && currentEvents(items);
  const rowOf = (
    item: AllDayItem
  ): Extract<DayItem, { type: "allDay" | "allDayTask" | "event" }> =>
    "task" in item
      ? { item, type: "allDayTask" }
      : (live?.get(eventKey(item.source)) ?? { item, type: "allDay" });
  /** The day whose "+N more" is open: an edit in it can leave none to count. */
  const [openDay, setOpenDay] = useState<string | null>(null);

  return (
    <div
      className="border-border bg-background/80 relative border-t"
      ref={rowRef}
      style={{ minHeight: isOpening ? keptHeight : undefined }}
    >
      {/* The day columns' lines, behind bars that cross them. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 flex">
        {days.map((day) => (
          <AllDayTarget date={day} key={day.toString()} />
        ))}
      </div>
      <div
        className={cn(
          "relative grid min-h-7 gap-y-1 py-1",
          isOpening && WAITS_FOR_EVENTS
        )}
        style={{
          gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
        }}
      >
        {bars.map((bar) => {
          const row = rowOf(bar.item);
          return (
            <div
              className="min-w-0"
              key={`${allDayKey(bar.item)}-${bar.slot}`}
              // Same edges as the timed blocks below (blockStyle),
              // except where the event goes on past the bar.
              style={{
                gridColumn: `${bar.slot + 1} / span ${bar.days}`,
                gridRow: bar.lane + 1,
                paddingLeft: bar.continuesBefore ? 0 : 1,
                paddingRight: bar.continuesAfter ? 0 : COLUMN_FREE_STRIP + 1,
              }}
            >
              {row.type === "allDayTask" ? (
                <AllDayTaskChip task={row.item.task} />
              ) : (
                <AllDayEventChip
                  barId={`bar-${allDayKey(bar.item)}-${days[bar.slot]}`}
                  continuesAfter={bar.continuesAfter}
                  continuesBefore={bar.continuesBefore}
                  row={row}
                  timeZone={timeZone}
                />
              )}
            </div>
          );
        })}
        {days.map((day, slot) => {
          const count = hidden[slot] ?? 0;
          const key = day.toString();
          return count > 0 || openDay === key ? (
            <div
              className={cn("min-w-0 pl-px", count === 0 && "invisible")}
              key={`${key}-more`}
              style={{ gridColumn: slot + 1, gridRow: MAX_ALL_DAY_LANES + 1 }}
            >
              <AllDayOverflow
                count={count}
                day={day}
                onOpenChange={(open) => setOpenDay(open ? key : null)}
                rows={(byDay.get(key) ?? []).map(rowOf)}
                timeZone={timeZone}
              />
            </div>
          ) : null;
        })}
      </div>
    </div>
  );
}

function AllDayTarget({ date }: { date: Temporal.PlainDate }) {
  const id = `all-day-${date}`;
  const { isOver, setNodeRef } = useDroppable({
    id,
    data: { type: "all-day" },
    // When the row grows or shrinks during a drag, dnd-kit takes the hours'
    // scrolling with it (days-view.tsx) for the hours having moved.
    resizeObserverConfig: {
      timeout: 0,
      updateMeasurementsFor: [id, `day-column-${date}`],
    },
  });
  return (
    <div
      className={cn(
        "border-border flex-1 border-r last:border-r-0",
        isOver && "bg-primary/15 ring-primary/60 ring-2 ring-inset"
      )}
      ref={setNodeRef}
    />
  );
}

/** "+N more" for a day's all-day row: opens the day's full list. */
function AllDayOverflow({
  count,
  day,
  onOpenChange,
  rows,
  timeZone,
}: {
  /** How many of the day's items have no bar. */
  count: number;
  day: Temporal.PlainDate;
  onOpenChange: (open: boolean) => void;
  rows: DayItem[];
  timeZone: string;
}) {
  return (
    <Popover onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          className="text-muted-foreground hover:bg-muted hover:text-foreground rounded-sm px-1 text-[11px]"
          type="button"
        >
          +{count} more
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        // Nothing in it has a time, so its rows give that column to the title.
        className="max-h-(--radix-popover-content-available-height) w-72 gap-1.5 overflow-y-auto p-2 [&_[data-slot=row-time]]:hidden"
      >
        <p className="text-muted-foreground px-1 text-xs font-medium">
          {day.toLocaleString(undefined, {
            day: "numeric",
            month: "long",
            weekday: "long",
          })}
        </p>
        {rows.map((row) => (
          <DayItemRow key={itemKey(row)} row={row} timeZone={timeZone} />
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** One line of a timed task's block (`TaskEvent`). It can't be dragged. */
function AllDayTaskChip({ task }: { task: Task }) {
  const { updateTaskOrAsk } = useTaskMutations();
  const editorButtonRef = useRef<HTMLButtonElement>(null);
  const isDone = task.status === "done";
  const surface = taskSurface(task);
  return (
    <TaskActionMenu
      editorButtonRef={editorButtonRef}
      surface="calendar"
      task={task}
    >
      <div
        className={cn(
          "relative flex items-center gap-1.5 rounded-[4px] py-0.5 pr-1.5",
          surface.className,
          isDone && "opacity-60"
        )}
        style={surface.style}
        title={task.title}
      >
        <Checkbox
          aria-label={`Done: ${task.title}`}
          checked={isDone}
          className="border-foreground/60 z-10 size-3.5 cursor-pointer"
          onCheckedChange={() =>
            updateTaskOrAsk({
              id: task.id,
              scope: "this",
              task: { status: isDone ? "todo" : "done" },
            })
          }
        />
        <TaskEditPopover surface="calendar" task={task}>
          <button
            className={cn(
              "focus-visible:after:ring-ring/60 min-w-0 flex-1 cursor-pointer truncate text-left text-[11px] leading-4 font-medium after:absolute after:inset-0 after:rounded-[4px] focus-visible:outline-none focus-visible:after:ring-2",
              isDone && "line-through"
            )}
            ref={editorButtonRef}
            type="button"
          >
            {task.title || "(No title)"}
          </button>
        </TaskEditPopover>
      </div>
    </TaskActionMenu>
  );
}

function AllDayEventChip({
  barId,
  continuesAfter,
  continuesBefore,
  row,
  timeZone,
}: {
  /** Its own for each bar: an event can have more than one. */
  barId: string;
  /** The event goes on past the bar's last day: its right end is open. */
  continuesAfter: boolean;
  /** The event started before the bar's first day: its left end is open. */
  continuesBefore: boolean;
  row: EventListItem;
  timeZone: string;
}) {
  const { source } = row.item;
  const normalizedPalette = useAtomValue(
    normalizedGoogleColorsAtomFamily(source.accountId)
  );
  const { background } = resolveGoogleEventColors({
    calendarBackgroundColor: source.calendarBackgroundColor,
    calendarForegroundColor: source.calendarForegroundColor,
    colorId: source.event.colorId,
    palette: normalizedPalette?.event,
  });
  const readOnlyReason = calendarEventEditBlockReason(
    source.event,
    source.accessRole
  );

  // The whole event's dates, not the days drawn, so opening a multi-day
  // event can't save it shorter.
  const { end, start } = eventRange(row, timeZone);
  const { accountId, calendarId, event } = source;
  const key = googleItemKey(accountId, calendarId, event.id);
  const moving = useIsItemMoving(key);
  const { setNodeRef, listeners, attributes } = useDraggable({
    id: barId,
    disabled: readOnlyReason !== null,
    data: {
      type: "google-event",
      accountId,
      calendarId,
      event,
      start,
      end,
    } satisfies DragData,
  });
  return (
    <EventEditPopover
      accountId={source.accountId}
      calendarId={source.calendarId}
      end={zonedDateTimeToDate(end)}
      event={source.event}
      readOnly={readOnlyReason !== null}
      readOnlyReason={readOnlyReason}
      start={zonedDateTimeToDate(start)}
    >
      <button
        ref={setNodeRef}
        {...ownPresses(listeners)}
        aria-describedby={attributes["aria-describedby"]}
        className={cn(
          moving && "opacity-0",
          !readOnlyReason && "cursor-grab",
          "event-surface block w-full max-w-full truncate rounded-[4px] py-0.5 pr-1.5 pl-2 text-left text-[11px] leading-4 font-medium",
          continuesBefore && "rounded-l-none",
          continuesAfter && "rounded-r-none"
        )}
        // Inline, over event-surface's own border and start bar: an open
        // end has neither.
        style={{
          ...eventColor(background),
          ...(continuesBefore && { borderLeftWidth: 0, boxShadow: "none" }),
          ...(continuesAfter && { borderRightWidth: 0 }),
        }}
        type="button"
      >
        {source.event.summary || "(No title)"}
      </button>
    </EventEditPopover>
  );
}
