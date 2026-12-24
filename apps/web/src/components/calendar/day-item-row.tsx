"use client";

import type { Task } from "@kompose/api/routers/task/contract";
import { pluginName } from "@kompose/plugins";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import { readChecklist } from "@kompose/state/checklist";
import type {
  DayItem,
  PositionedWorkout,
  TaskSegment,
} from "@kompose/state/day-items";
import { eventKey } from "@kompose/state/day-items";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import { workoutBlockStats } from "@kompose/state/workout-stats";
import { useAtomValue } from "jotai";
import type { KeyboardEvent } from "react";
import { useRef } from "react";
import { tagInk } from "@/components/tags/tag-glyph";
import { TaskActionMenu } from "@/components/task-form/task-action-menu";
import { TaskEditPopover } from "@/components/task-form/task-edit-popover";
import { Checkbox } from "@/components/ui/checkbox";
import type { EventListItem } from "./event-list-row";
import { EventListRow, editorTimes, ListRowBody } from "./event-list-row";
import type { BlockDetail } from "./events/block-content";
import { detailKey } from "./events/block-content";
import { EventEditPopover } from "./events/event-edit-popover";
import { taskDetails, taskMarkSwatch } from "./events/task-event";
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
  opensPick = true,
  row,
  timeZone,
}: {
  /**
   * False where the event has a bar too, which a pick opens instead, and until
   * the list around it is open: an editor opened with it would lie under it.
   */
  opensPick?: boolean;
  row: DayItem;
  timeZone: string;
}) {
  if (row.type === "task" || row.type === "allDayTask") {
    return (
      <TaskItem
        opensPick={opensPick}
        segment={row.type === "task" ? row.item : null}
        task={row.item.task}
      />
    );
  }
  if (row.type === "workout") {
    return <WorkoutItem workout={row.item} />;
  }
  return <EventItem opensPick={opensPick} row={row} timeZone={timeZone} />;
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
  opensPick,
  row,
  timeZone,
}: {
  opensPick: boolean;
  row: EventListItem;
  timeZone: string;
}) {
  const { source } = row.item;
  // An overnight event has a row on its second day too.
  const startsHere =
    row.type !== "event" ||
    row.item.segmentStart.toPlainDate().equals(row.item.start.toPlainDate());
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
      requestKey={opensPick && startsHere ? eventKey(source) : undefined}
      {...editorTimes(row, timeZone)}
    >
      <button className={ROW_CLASS} type="button">
        <EventListRow row={row} />
      </button>
    </EventEditPopover>
  );
}

/**
 * Enter or a click opens the task's editor; Space ticks it, from the row
 * or its checkbox, which is laid over the row's mark column.
 */
function TaskItem({
  opensPick,
  segment,
  task,
}: {
  opensPick: boolean;
  /** Its time that day; none for a task with a day and no time. */
  segment: TaskSegment | null;
  task: Task;
}) {
  const editorButtonRef = useRef<HTMLButtonElement>(null);
  const { updateTaskOrAsk } = useTaskMutations();
  const subtasks = useAtomValue(subtaskFactsAtomFamily(task.id));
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
          surface={opensPick ? "calendar" : undefined}
          task={task}
        >
          <button
            aria-keyshortcuts="Space"
            className={ROW_CLASS}
            onKeyDown={takeSpace}
            onKeyUp={takeSpace}
            ref={editorButtonRef}
            type="button"
          >
            <ListRowBody
              details={
                <Details
                  details={taskDetails(
                    task,
                    readChecklist(task.description ?? "").items,
                    subtasks
                  )}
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
      </div>
    </TaskActionMenu>
  );
}
