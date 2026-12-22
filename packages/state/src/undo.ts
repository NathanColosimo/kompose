import type { Task } from "@kompose/api/routers/task/contract";
import type { Temporal } from "temporal-polyfill";
import type { TaskUpdateVariables } from "./subtasks";
import { changedFields } from "./task-edits";
import { formatDayLabel, formatDuration } from "./temporal-utils";

export interface UndoNotice {
  detail?: string;
  /** "Moved “Buy milk” to tomorrow" */
  message: string;
  /** Unset on the notice that it's been undone. */
  undo?: () => void;
}

/** One task an action changed. */
export interface ChangedTask {
  after: Task;
  before: Task;
}

/** What one press of Undo takes back: a task, and the subtasks that went with it. */
export interface UndoStep {
  changed: readonly ChangedTask[];
  id: string;
}

/** What an action can change. Words typed in the same save are never undone. */
function undoable(task: Task) {
  const {
    completedAt,
    dueDate,
    durationMinutes,
    startDate,
    startTime,
    status,
  } = task;
  return {
    completedAt,
    dueDate,
    durationMinutes,
    startDate,
    startTime,
    status,
  };
}

/** A task before its subtasks. */
export function changedTasks(
  before: readonly Task[],
  after: readonly Task[]
): ChangedTask[] {
  const were = new Map(before.map((task) => [task.id, task]));
  return after
    .flatMap((task) => {
      const was = were.get(task.id);
      return was &&
        was !== task &&
        Object.keys(changedFields(undoable(was), undoable(task))).length > 0
        ? [{ after: task, before: was }]
        : [];
    })
    .sort(
      (a, b) =>
        Number(a.after.parentTaskId !== null) -
        Number(b.after.parentTaskId !== null)
    );
}

const CLOCK = { hour: "numeric", minute: "2-digit" } as const;

/** What an action did, for its notice. */
export function describeAction(
  [{ after, before }, ...subtasks]: readonly [ChangedTask, ...ChangedTask[]],
  today: Temporal.PlainDate
): Omit<UndoNotice, "undo"> {
  const title = `“${after.title || "(No title)"}”`;
  const day = (date: Temporal.PlainDate) => {
    const label = formatDayLabel(date, today);
    return Math.abs(today.until(date).days) < 2 ? label.toLowerCase() : label;
  };
  const withSubtasks =
    subtasks.length === 0
      ? undefined
      : `And its ${subtasks.length === 1 ? "subtask" : `${subtasks.length} subtasks`}`;
  if (after.status !== before.status) {
    return {
      detail: withSubtasks,
      message:
        after.status === "done"
          ? `Completed ${title}`
          : `Marked ${title} as not done`,
    };
  }
  if (after.durationMinutes !== before.durationMinutes) {
    return {
      message: `Made ${title} ${formatDuration(after.durationMinutes)} long`,
    };
  }
  const { dueDate, startDate, startTime } = after;
  // An overdue task stays there whatever day it's planned for.
  const isStillToday =
    dueDate && today.until(dueDate).sign < 0 && !startDate?.equals(today);
  const clock = startTime
    ? ` at ${startTime.toLocaleString(undefined, CLOCK)}`
    : "";
  return {
    detail: isStillToday
      ? `Still in Today: it was due ${day(dueDate)}`
      : withSubtasks,
    message: `Moved ${title} to ${startDate ? day(startDate) + clock : "the Inbox"}`,
  };
}

/**
 * The updates that take an action back. Each writes only what the action
 * changed. The task's last update counts as the one before it, so the Inbox
 * lists it where it was. A task that no longer has what the action gave it
 * stays as it is: another device can have changed it since.
 */
export function undoUpdates(
  step: UndoStep,
  tasks: readonly Task[]
): TaskUpdateVariables[] {
  return step.changed.flatMap((each) => {
    const { after, before } = each;
    const now = tasks.find(({ id }) => id === after.id);
    const old = changedFields(undoable(after), undoable(before));
    const since = now && changedFields(undoable(after), undoable(now));
    // The server stamps its own `completedAt`, a moment after the app.
    if (
      !since ||
      Object.keys(old).some((key) => key !== "completedAt" && key in since)
    ) {
      return [];
    }
    return [
      {
        id: after.id,
        moveSubtasksInside: true,
        scope: "this",
        task: { ...old, updatedAt: before.updatedAt },
        undoes: { changed: [each], id: step.id },
      },
    ];
  });
}
