import type {
  TaskSelectDecoded,
  TaskUpdateDecoded,
} from "@kompose/api/routers/task/contract";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
  subtaskNestingError,
} from "@kompose/api/routers/task/subtasks";
import { Temporal } from "temporal-polyfill";

/**
 * Subtasks as the apps read them from the `tasks.list` cache. The rules are
 * the server's, from `@kompose/api/routers/task/subtasks`; see "Subtasks" in
 * documents/state.md.
 */

/** A task's subtasks, in the order they were added. */
export function subtasksOf(
  tasks: readonly TaskSelectDecoded[],
  parentId: string
): TaskSelectDecoded[] {
  return tasks
    .filter((task) => task.parentTaskId === parentId)
    .sort((a, b) => Temporal.Instant.compare(a.createdAt, b.createdAt));
}

/** Subtasks done out of all, for each parent that has any. */
export function subtaskProgressByParent(
  tasks: readonly TaskSelectDecoded[]
): Map<string, { done: number; total: number }> {
  const progress = new Map<string, { done: number; total: number }>();
  for (const task of tasks) {
    if (task.parentTaskId === null) {
      continue;
    }
    const counts = progress.get(task.parentTaskId) ?? { done: 0, total: 0 };
    counts.total += 1;
    if (task.status === "done") {
      counts.done += 1;
    }
    progress.set(task.parentTaskId, counts);
  }
  return progress;
}

export function openSubtaskCount(
  tasks: readonly TaskSelectDecoded[],
  parentId: string
): number {
  return tasks.filter(
    (task) => task.parentTaskId === parentId && task.status !== "done"
  ).length;
}

/** The task's parent, when it is a subtask and the parent is loaded. */
export function parentOf(
  tasks: readonly TaskSelectDecoded[],
  task: Pick<TaskSelectDecoded, "parentTaskId">
): TaskSelectDecoded | null {
  if (task.parentTaskId === null) {
    return null;
  }
  return tasks.find((candidate) => candidate.id === task.parentTaskId) ?? null;
}

/** Whether a new task could be made a subtask of `task`. */
export function canHaveSubtasks(task: TaskSelectDecoded): boolean {
  return (
    subtaskNestingError({ hasSubtasks: false, recurring: false }, task) === null
  );
}

const RANGE_FORMAT = {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
} as const;

function utcDate(date: Temporal.PlainDate): Date {
  return new Date(Date.UTC(date.year, date.month - 1, date.day));
}

/** "Dec 10 – 20", "from Dec 10" or "until Dec 20": the dates a subtask keeps inside. */
function parentRangeLabel({
  dueDate,
  startDate,
}: Pick<TaskSelectDecoded, "dueDate" | "startDate">): string {
  const format = new Intl.DateTimeFormat(undefined, RANGE_FORMAT);
  if (startDate && dueDate) {
    return format.formatRange(utcDate(startDate), utcDate(dueDate));
  }
  if (startDate) {
    return `from ${format.format(utcDate(startDate))}`;
  }
  if (dueDate) {
    return `until ${format.format(utcDate(dueDate))}`;
  }
  return "";
}

/** "Outside English project 4 (Dec 10 – 20)" */
export function outsideParentMessage(
  parent: Pick<TaskSelectDecoded, "dueDate" | "startDate" | "title">
): string {
  return `Outside ${parent.title || "its parent"} (${parentRangeLabel(parent)})`;
}

/**
 * A subtask's new dates or time that fall outside its parent's, refused
 * before anything is sent.
 */
export class OutsideParentError extends Error {
  constructor(parent: TaskSelectDecoded) {
    super(outsideParentMessage(parent));
    this.name = "OutsideParentError";
  }
}

/**
 * The parent that `changes` to task `id` would put it outside of, or null
 * when they keep it inside, it isn't a subtask, or the parent isn't loaded
 * (the server still checks).
 */
export function parentLeftBy(
  tasks: readonly TaskSelectDecoded[],
  id: string,
  changes: Pick<
    TaskUpdateDecoded,
    "dueDate" | "durationMinutes" | "startDate" | "startTime"
  >
): TaskSelectDecoded | null {
  const task = tasks.find((candidate) => candidate.id === id);
  const parent = task && parentOf(tasks, task);
  if (!(task && parent)) {
    return null;
  }
  const schedule = {
    dueDate: changes.dueDate === undefined ? task.dueDate : changes.dueDate,
    durationMinutes: changes.durationMinutes ?? task.durationMinutes,
    startDate:
      changes.startDate === undefined ? task.startDate : changes.startDate,
    startTime:
      changes.startTime === undefined ? task.startTime : changes.startTime,
  };
  return isSubtaskInsideParent(schedule, parent) ? null : parent;
}

/** What `moveSubtasksInside` does to the parent's subtasks, before the server answers. */
export function withSubtasksMovedInside(
  tasks: readonly TaskSelectDecoded[],
  parent: Pick<TaskSelectDecoded, "dueDate" | "id" | "startDate">
): TaskSelectDecoded[] {
  return tasks.map((task) =>
    task.parentTaskId === parent.id && !isSubtaskInsideParent(task, parent)
      ? { ...task, ...moveSubtaskInsideParent(task, parent) }
      : task
  );
}

/** What `completeOpenSubtasks` does to the parent's subtasks, before the server answers. */
export function withOpenSubtasksDone(
  tasks: readonly TaskSelectDecoded[],
  parentId: string,
  now: Temporal.Instant
): TaskSelectDecoded[] {
  return tasks.map((task) =>
    task.parentTaskId === parentId && task.status !== "done"
      ? { ...task, status: "done", updatedAt: now }
      : task
  );
}

/** A deleted task's subtasks go with it. */
export function withoutTaskAndSubtasks(
  tasks: readonly TaskSelectDecoded[],
  id: string
): TaskSelectDecoded[] {
  return tasks.filter((task) => task.id !== id && task.parentTaskId !== id);
}
