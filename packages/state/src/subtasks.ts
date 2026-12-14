import type {
  TaskSelectDecoded,
  TaskUpdateDecoded,
} from "@kompose/api/routers/task/contract";
import { isSubtaskInsideParent } from "@kompose/api/routers/task/subtasks";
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

const SHORT_DATE = { day: "numeric", month: "short" } as const;

/**
 * "Outside English project 4 (Dec 10 – Dec 20)", "(from Dec 10)" or
 * "(until Dec 20)". Each end on its own: the phone's Hermes has no
 * `formatRange`.
 */
export function outsideParentMessage({
  dueDate,
  startDate,
  title,
}: Pick<TaskSelectDecoded, "dueDate" | "startDate" | "title">): string {
  const name = title || "its parent";
  const start = startDate?.toLocaleString(undefined, SHORT_DATE);
  const due = dueDate?.toLocaleString(undefined, SHORT_DATE);
  if (start && due) {
    return `Outside ${name} (${start} – ${due})`;
  }
  return start
    ? `Outside ${name} (from ${start})`
    : `Outside ${name} (until ${due})`;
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
  const parent = tasks.find((candidate) => candidate.id === task?.parentTaskId);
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
