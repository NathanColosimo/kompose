import { useDraggable, useDroppable } from "@dnd-kit/core";
import type { Task } from "@kompose/api/routers/task/contract";
import { eventTitle } from "@kompose/google-cal/event-title";
import { allDayLayout, MAX_ALL_DAY_LANES } from "@kompose/state/all-day-bars";
import type {
  AllDayGoogleEvent,
  AllDayItem,
  ItemsByDay,
} from "@kompose/state/day-items";
import { allDayKey, eventKey } from "@kompose/state/day-items";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { EVENT_FROM_ROW_MINUTES } from "@kompose/state/google-event-times";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { startOfDayZoned } from "@kompose/state/temporal-utils";
import { useMemo, useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { Checkbox } from "@/components/ui/checkbox";
import { PopoverTrigger } from "@/components/ui/popover";
import { zonedDateTimeToDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { TaskActionMenu } from "../task-form/task-action-menu";
import { ownPresses } from "./dnd/helpers";
import type { DayDropData, DragData } from "./dnd/types";
import { barEnds } from "./event-position";
import { eventColor } from "./events/block-content";
import { EventEditPopover } from "./events/event-edit-popover";
import { taskSurface } from "./events/task-event";
import { useEventBackground } from "./events/use-event-background";
import { COLUMN_FREE_STRIP } from "./time-grid/day-column";

/**
 * What the days shown have without a time: one bar per event across its days,
 * and the tasks, in two lanes. "+N more" shows the rest too. Every loaded day goes
 * into the layout, not only those shown, so a bar knows when its event
 * goes on past the first or last day.
 */
export function AllDayRow({
  days,
  items: { allDay, allDayTasks },
  timeZone,
}: {
  days: Temporal.PlainDate[];
  items: ItemsByDay;
  timeZone: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const { bars, hidden, rows } = useMemo(() => {
    const byDay = new Map<string, AllDayItem[]>(allDay);
    for (const [day, tasks] of allDayTasks) {
      byDay.set(day, [
        ...(byDay.get(day) ?? []),
        // As they were made, not the done ones last: a tick moves nothing.
        ...tasks.toSorted((a, b) => (a.task.id < b.task.id ? -1 : 1)),
      ]);
    }
    return allDayLayout({
      byDay,
      count: days.length,
      days: days.map((date, slot) => ({ date, key: date.toString(), slot })),
      firstSlot: 0,
    });
  }, [allDay, allDayTasks, days]);

  return (
    <div className="border-border bg-background/80 relative border-t">
      {/* The day columns' lines, behind bars that cross them. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 flex">
        {days.map((day) => (
          <AllDayTarget date={day} key={day.toString()} />
        ))}
      </div>
      <div
        className="relative grid max-h-[33vh] min-h-7 scrollbar-none gap-y-1 overflow-y-auto py-1 [&::-webkit-scrollbar]:hidden"
        style={{
          gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
        }}
      >
        {bars.map((bar) => {
          const isHidden = !isOpen && bar.lane >= MAX_ALL_DAY_LANES;
          return (
            <div
              // Hidden ones stay, under "+N more": an event that arrives can
              // push out an item whose editor is open, with words in it.
              className={cn(
                "min-w-0",
                isHidden && "invisible absolute inset-x-0"
              )}
              key={allDayKey(bar.item)}
              // Same edges as the timed blocks below (blockStyle),
              // except where the event goes on past the days shown.
              style={{
                gridColumn: `${bar.slot + 1} / span ${bar.days}`,
                gridRow: (isHidden ? MAX_ALL_DAY_LANES : bar.lane) + 1,
                paddingLeft: bar.continuesBefore ? 0 : 1,
                paddingRight: bar.continuesAfter ? 0 : COLUMN_FREE_STRIP + 1,
              }}
            >
              {"task" in bar.item ? (
                <AllDayTaskChip task={bar.item.task} />
              ) : (
                <AllDayEventChip
                  continuesAfter={bar.continuesAfter}
                  continuesBefore={bar.continuesBefore}
                  item={bar.item}
                  timeZone={timeZone}
                />
              )}
            </div>
          );
        })}
        {days.map((day, slot) => {
          const count = hidden[slot] ?? 0;
          return count > 0 ? (
            <div
              className="flex min-w-0 pl-px"
              key={`${day.toString()}-more`}
              style={{
                gridColumn: slot + 1,
                gridRow: (isOpen ? (rows[slot] ?? 0) : MAX_ALL_DAY_LANES) + 1,
              }}
            >
              <button
                aria-expanded={isOpen}
                className="text-muted-foreground hover:bg-muted hover:text-foreground h-5.5 truncate rounded-sm px-1 text-[11px]"
                onClick={() => setIsOpen(!isOpen)}
                type="button"
              >
                {isOpen ? "Show less" : `+${count} more`}
              </button>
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
    data: { date, type: "all-day" } satisfies DayDropData,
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

/** A task with a day and no time: one line of a task's block. */
function AllDayTaskChip({ task }: { task: Task }) {
  const editorButtonRef = useRef<HTMLButtonElement>(null);
  const { updateTaskOrAsk } = useTaskMutations();
  const { active, attributes, listeners, setNodeRef } = useDraggable({
    data: {
      block: null,
      itemId: task.id,
      minutes: task.durationMinutes,
      task,
      type: "task",
    } satisfies DragData,
    id: `bar-${task.id}`,
  });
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
          "relative flex cursor-grab items-center gap-1 rounded-[4px] py-0.5 text-[11px] leading-4 font-medium",
          surface.className,
          isDone && "text-muted-foreground line-through",
          active?.data.current?.itemId === task.id && "opacity-0"
        )}
        ref={setNodeRef}
        style={surface.style}
        title={task.title}
        {...ownPresses(listeners)}
      >
        <Checkbox
          aria-label={`Done: ${task.title}`}
          checked={isDone}
          className="border-foreground/60 z-10 size-3 cursor-pointer after:-inset-1"
          onCheckedChange={() =>
            updateTaskOrAsk({
              id: task.id,
              scope: "this",
              task: { status: isDone ? "todo" : "done" },
            })
          }
        />
        <PopoverTrigger asChild>
          <button
            aria-describedby={attributes["aria-describedby"]}
            className="focus-visible:after:ring-ring/60 min-w-0 flex-1 truncate pr-1.5 text-left outline-none after:absolute after:inset-0 after:rounded-[4px] focus-visible:after:ring-2 focus-visible:after:ring-inset"
            ref={editorButtonRef}
            type="button"
          >
            {task.title}
          </button>
        </PopoverTrigger>
      </div>
    </TaskActionMenu>
  );
}

function AllDayEventChip({
  continuesAfter,
  continuesBefore,
  item: { date, source },
  timeZone,
}: {
  /** The event goes on past the last day shown: its right end is open. */
  continuesAfter: boolean;
  /** The event started before the first day shown: its left end is open. */
  continuesBefore: boolean;
  item: AllDayGoogleEvent;
  timeZone: string;
}) {
  const background = useEventBackground(source);
  const readOnlyReason = calendarEventEditBlockReason(
    source.event,
    source.accessRole
  );

  // The whole event's dates, not the days drawn, so opening a multi-day
  // event can't save it shorter.
  const endDate = source.event.end.date
    ? Temporal.PlainDate.from(source.event.end.date)
    : date.add({ days: 1 });

  const start = startOfDayZoned(date, timeZone);
  const end = startOfDayZoned(endDate, timeZone);
  const itemId = eventKey(source);
  const ends = barEnds({ continuesAfter, continuesBefore });
  const { active, setNodeRef, listeners, attributes } = useDraggable({
    id: `bar-${itemId}`,
    disabled: readOnlyReason !== null,
    data: {
      end,
      itemId,
      minutes: EVENT_FROM_ROW_MINUTES,
      source,
      start,
      type: "event",
    } satisfies DragData,
  });
  return (
    <EventEditPopover
      accountId={source.accountId}
      calendarId={source.calendarId}
      end={zonedDateTimeToDate(end)}
      event={source.event}
      readOnlyReason={readOnlyReason}
      start={zonedDateTimeToDate(start)}
    >
      <button
        ref={setNodeRef}
        {...ownPresses(listeners)}
        aria-describedby={attributes["aria-describedby"]}
        className={cn(
          active?.data.current?.itemId === itemId && "opacity-0",
          !readOnlyReason && "cursor-grab",
          "event-surface block w-full max-w-full truncate rounded-[4px] py-0.5 pr-1.5 pl-2 text-left text-[11px] leading-4 font-medium",
          ends.className
        )}
        style={{ ...eventColor(background), ...ends.style }}
        type="button"
      >
        {eventTitle(source.event)}
      </button>
    </EventEditPopover>
  );
}
