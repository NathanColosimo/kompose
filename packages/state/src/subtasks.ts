import type {
  Task,
  TaskChanges,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { isSubtaskInsideParent } from "@kompose/api/routers/task/subtasks";
import { Temporal } from "temporal-polyfill";
import { formatDuration, formatScheduledAt } from "./temporal-utils";

/**
 * Subtasks as the apps read them from the `tasks.list` cache, and what both
 * apps say about them. The rules are the server's; see "Subtasks" in
 * documents/state.md.
 */

type Dates = Pick<Task, "dueDate" | "startDate">;

/** A task's subtasks, in their order: as set, then as added. */
export function subtasksOf(tasks: readonly Task[], parentId: string): Task[] {
  return tasks
    .filter((task) => task.parentTaskId === parentId)
    .sort(
      (a, b) =>
        a.subtaskPosition - b.subtaskPosition ||
        Temporal.Instant.compare(a.createdAt, b.createdAt)
    );
}

const SHORT_DATE = { day: "numeric", month: "short" } as const;

/**
 * Null when `dates` fit inside `parent`'s, or why not: "“English project 4”
 * runs from Dec 10 to Dec 20", naming only the ends it has.
 */
export function outsideParent(
  dates: Dates,
  parent: Dates & Pick<Task, "title">
): string | null {
  if (isSubtaskInsideParent(dates, parent)) {
    return null;
  }
  const { dueDate, startDate } = parent;
  const day = (date: Temporal.PlainDate | null) =>
    date?.toLocaleString(undefined, SHORT_DATE);
  let range: string;
  if (!startDate) {
    range = `is due ${day(dueDate)}`;
  } else if (!dueDate) {
    range = `starts ${day(startDate)}`;
  } else if (Temporal.PlainDate.compare(startDate, dueDate) < 0) {
    range = `runs from ${day(startDate)} to ${day(dueDate)}`;
  } else {
    // One that starts after it's due holds its subtasks on its start day.
    range = `is on ${day(startDate)}`;
  }
  return `${parent.title ? `“${parent.title}”` : "The parent task"} ${range}`;
}

/**
 * "30m of 2h 30m done": the length of `task` and its subtasks together, and
 * of the ones done.
 */
export function subtaskTotals(
  task: Pick<Task, "durationMinutes" | "status">,
  subtasks: readonly Pick<Task, "durationMinutes" | "status">[]
): string {
  let done = 0;
  let total = 0;
  for (const { durationMinutes, status } of [task, ...subtasks]) {
    total += durationMinutes;
    if (status === "done") {
      done += durationMinutes;
    }
  }
  return `${formatDuration(done)} of ${formatDuration(total)} done`;
}

/** "Today 9:00 AM", "Dec 12" or "Due Dec 14": when a subtask is planned. */
export function subtaskWhen(
  task: Pick<Task, "dueDate" | "startDate" | "startTime">,
  today: Temporal.PlainDate,
  timeZone: string
): string | null {
  if (task.startDate && task.startTime) {
    return formatScheduledAt(
      task.startDate.toZonedDateTime({ plainTime: task.startTime, timeZone }),
      today
    );
  }
  if (task.startDate) {
    return task.startDate.toLocaleString(undefined, SHORT_DATE);
  }
  return task.dueDate
    ? `Due ${task.dueDate.toLocaleString(undefined, SHORT_DATE)}`
    : null;
}

export interface TaskUpdateVariables {
  /** When the task ends up done, finish its open subtasks too. */
  completeOpenSubtasks?: boolean;
  id: string;
  /** Move subtasks the task's new dates would leave outside them inside. */
  moveSubtasksInside?: boolean;
  scope: UpdateScope;
  task: TaskChanges;
}

/**
 * What an update waits on. The app asks it, and sends `update` with `flag`
 * set to the answer, or nothing on Cancel.
 */
export interface TaskQuestion {
  flag: "completeOpenSubtasks" | "moveSubtasksInside";
  message: string;
  title: string;
  update: TaskUpdateVariables;
}

/**
 * What to ask before `update` is sent, from the cached tasks: whether to
 * finish the open subtasks of a task marked done, then whether to move the
 * subtasks its new dates leave outside, which the server refuses otherwise.
 */
export function questionBeforeUpdate(
  tasks: readonly Task[],
  update: TaskUpdateVariables
): TaskQuestion | null {
  const task = tasks.find((candidate) => candidate.id === update.id);
  const subtasks = tasks.filter(
    (candidate) => candidate.parentTaskId === update.id
  );
  if (!task) {
    return null;
  }
  const open = subtasks.filter((subtask) => subtask.status !== "done").length;
  if (
    update.task.status === "done" &&
    update.completeOpenSubtasks === undefined &&
    open > 0
  ) {
    return {
      flag: "completeOpenSubtasks",
      message: "Otherwise only this task is marked done.",
      title: `Also finish ${open} open ${open === 1 ? "subtask" : "subtasks"}?`,
      update,
    };
  }
  const { dueDate = task.dueDate, startDate = task.startDate } = update.task;
  const outside = subtasks.filter(
    (subtask) => !isSubtaskInsideParent(subtask, { dueDate, startDate })
  );
  if (update.moveSubtasksInside === undefined && outside.length > 0) {
    return {
      flag: "moveSubtasksInside",
      message: `The new dates leave these outside them: ${outside.map(({ title }) => title).join(", ")}.`,
      title: "Move subtasks inside the new dates?",
      update,
    };
  }
  return null;
}
