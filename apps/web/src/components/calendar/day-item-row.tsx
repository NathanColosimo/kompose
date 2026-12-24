"use client";

import type { Task } from "@kompose/api/routers/task/contract";
import { pluginName } from "@kompose/plugins";
import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import { readChecklist } from "@kompose/state/checklist";
import type {
  DayItem,
  PositionedWorkout,
  TaskSegment,
} from "@kompose/state/day-items";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { blockDetail } from "@kompose/state/task-blocks";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import { workoutBlockStats } from "@kompose/state/workout-stats";
import { useAtomValue } from "jotai";
import { CircleCheck, CircleDashed } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useRef } from "react";
import { tagInk } from "@/components/tags/tag-glyph";
import { TaskActionMenu } from "@/components/task-form/task-action-menu";
import { TaskEditPopover } from "@/components/task-form/task-edit-popover";
import { Checkbox } from "@/components/ui/checkbox";
import type { EventListItem } from "./event-list-row";
import { EventListRow, editorTimes, ListRowBody } from "./event-list-row";
import type { BlockDetail } from "./events/block-content";
import { detailKey, eventColor } from "./events/block-content";
import { EventEditPopover } from "./events/event-edit-popover";
import {
  opensFromSearch,
  taskDetails,
  taskMarkSwatch,
} from "./events/task-event";
import {
  WORKOUT_COLOR,
  WORKOUT_STAT_ICONS,
  WorkoutPopover,
} from "./events/workout-details";

const ROW_CLASS =
  "hover:bg-accent/60 focus-visible:bg-accent aria-expanded:bg-accent data-[state=open]:bg-accent flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm outline-none";

function Details({ details }: { details: BlockDetail[] }) {
  if (details.length === 0) {
    return null;
  }
  return (
    <span className="flex min-w-0 gap-3">
      {details.map(({ icon: Icon, label }) => (
        <span
          className="flex min-w-0 items-center gap-1"
          key={detailKey({ icon: Icon, label })}
        >
          <Icon aria-hidden className="size-3 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
      ))}
    </span>
  );
}

/**
 * An item of a day as a line of a list (the agenda, a month's day): Enter
 * or a click opens its editor or, for a workout, its numbers.
 */
export function DayItemRow({
  row,
  timeZone,
}: {
  row: DayItem;
  timeZone: string;
}) {
  if (row.type === "task" || row.type === "allDayTask") {
    return (
      <TaskItem
        segment={row.type === "task" ? row.item : null}
        task={row.item.task}
      />
    );
  }
  if (row.type === "workout") {
    return <WorkoutItem workout={row.item} />;
  }
  return <EventItem row={row} timeZone={timeZone} />;
}

function WorkoutItem({ workout }: { workout: PositionedWorkout }) {
  const { details, end, pluginId, start } = workout;
  const title = workout.title || "Workout";
  return (
    <WorkoutPopover
      details={details}
      end={end}
      source={pluginName(pluginId)}
      start={start}
      title={title}
    >
      <button className={ROW_CLASS} type="button">
        <ListRowBody
          bar={WORKOUT_COLOR}
          details={
            <Details
              details={workoutBlockStats(details).map((stat) => ({
                icon: WORKOUT_STAT_ICONS[stat.key],
                label: stat.blockLabel,
              }))}
            />
          }
          time={formatTimeRange(start, end)}
          title={title}
        />
      </button>
    </WorkoutPopover>
  );
}

function EventItem({
  row,
  timeZone,
}: {
  row: EventListItem;
  timeZone: string;
}) {
  const { source } = row.item;
  const readOnlyReason = calendarEventEditBlockReason(
    source.event,
    source.accessRole
  );
  return (
    <EventEditPopover
      accountId={source.accountId}
      calendarId={source.calendarId}
      event={source.event}
      readOnly={readOnlyReason !== null}
      readOnlyReason={readOnlyReason}
      {...editorTimes(row, timeZone)}
    >
      <button className={ROW_CLASS} type="button">
        <EventListRow row={row} />
      </button>
    </EventEditPopover>
  );
}

/**
 * Enter or a click opens the task's editor; Space ticks a whole task, from the row
 * or its checkbox, which is laid over the row's mark column.
 */
function TaskItem({
  segment,
  task,
}: {
  /** Its time that day; none for a task with a day and no time. */
  segment: TaskSegment | null;
  task: Task;
}) {
  const editorButtonRef = useRef<HTMLButtonElement>(null);
  const { updateTaskOrAsk } = useTaskMutations();
  const subtasks = useAtomValue(subtaskFactsAtomFamily(task.id));
  const now = useAtomValue(nowZonedDateTimeAtom);
  const block = segment?.block ?? null;
  const isDone = task.status === "done";
  const ink = tagInk(taskMarkSwatch(task));
  const toggle = () =>
    updateTaskOrAsk({
      id: task.id,
      scope: "this",
      task: { status: isDone ? "todo" : "done" },
    });
  // A button's Space clicks it on keyup, which would open the editor too.
  const takeSpace = (event: KeyboardEvent) => {
    if (event.key !== " ") {
      return;
    }
    event.preventDefault();
    if (event.type === "keydown" && !event.repeat) {
      toggle();
    }
  };
  return (
    <TaskActionMenu
      editorButtonRef={editorButtonRef}
      surface="calendar"
      task={task}
    >
      <div className="relative">
        <TaskEditPopover
          align="start"
          side="right"
          surface={opensFromSearch({ block, task }) ? "calendar" : null}
          task={task}
        >
          <button
            aria-keyshortcuts={block ? undefined : "Space"}
            className={ROW_CLASS}
            onKeyDown={block ? undefined : takeSpace}
            onKeyUp={block ? undefined : takeSpace}
            ref={editorButtonRef}
            type="button"
          >
            <ListRowBody
              bar={block ? eventColor(ink) : undefined}
              details={
                <Details
                  details={[
                    ...blockDetail(block, now, {
                      needsConfirming: CircleDashed,
                      worked: CircleCheck,
                    }),
                    ...taskDetails(
                      task,
                      readChecklist(task.description ?? "").items,
                      subtasks
                    ),
                  ]}
                />
              }
              struck={isDone}
              time={
                segment
                  ? formatTimeRange(segment.start, segment.end)
                  : "No time"
              }
              title={task.title}
            />
          </button>
        </TaskEditPopover>
        {/* The row takes Space, so the checkbox is one more Tab stop for nothing. */}
        {block ? null : (
          <Checkbox
            aria-label={`Done: ${task.title}`}
            checked={isDone}
            className="absolute top-1/2 left-3 -translate-y-1/2"
            onCheckedChange={toggle}
            style={{
              backgroundColor: isDone ? ink : undefined,
              borderColor: ink,
            }}
            tabIndex={-1}
          />
        )}
      </div>
    </TaskActionMenu>
  );
}
