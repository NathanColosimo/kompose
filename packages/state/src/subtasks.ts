import type { Task, UpdateTaskInput } from "@kompose/api/routers/task/contract";
import type { TaskDates } from "@kompose/api/routers/task/subtasks";
import {
  isSubtaskInsideParent,
  parentRangeMessage,
} from "@kompose/api/routers/task/subtasks";
import { Temporal } from "temporal-polyfill";
import { blockMinutes } from "./task-blocks";
import { formatDuration, formatScheduledAt } from "./temporal-utils";

/**
 * Subtasks as the apps read them from the `tasks.list` cache, and what both
 * apps say about them. The rules are the server's; see "Subtasks" in
 * documents/state.md.
 */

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
 * Null when `dates` fit inside `parent`'s, or why not: "Outside English
 * project 4 range: start Dec 10 - due Dec 20", naming only the ends it has.
 */
export function outsideParent(
  dates: TaskDates,
  parent: TaskDates & Pick<Task, "title">
): string | null {
  return isSubtaskInsideParent(dates, parent)
    ? null
    : parentRangeMessage(parent);
}

type TaskTime = Pick<Task, "blocks" | "durationMinutes" | "status">;

/**
 * "30m of 2h 30m done": the length of `task` and its subtasks together, and
 * how much is done: all of a done task, and of an open one the time worked
 * in its blocks. With blocks, `durationMinutes` is only the next one's.
 */
export function subtaskTotals(
  task: TaskTime,
  subtasks: readonly TaskTime[]
): string {
  let done = 0;
  let total = 0;
  for (const each of [task, ...subtasks]) {
    const { total: scheduled, worked } = blockMinutes(each);
    const length = each.blocks.length > 0 ? scheduled : each.durationMinutes;
    total += length;
    done += each.status === "done" ? length : worked;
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

/**
 * What an update waits on. The app asks it, and sends `update` with `flag`
 * set to the answer, or nothing on Cancel.
 */
export interface TaskQuestion {
  flag: "completeOpenSubtasks" | "moveSubtasksInside";
  message: string;
  title: string;
  update: UpdateTaskInput;
}

/**
 * What to ask before `update` is sent, from the cached tasks: whether to
 * finish the open subtasks of a task marked done, then whether to move the
 * subtasks its new dates leave outside, which the server refuses otherwise.
 */
export function questionBeforeUpdate(
  tasks: readonly Task[],
  update: UpdateTaskInput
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
  const next = { blocks: task.blocks, dueDate, startDate };
  const outside = subtasks.filter(
    (subtask) => !isSubtaskInsideParent(subtask, next)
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
