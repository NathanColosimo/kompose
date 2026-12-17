import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { plural } from "@/lib/time-format";

/**
 * The subtasks that finishing or deleting tasks takes with them, for the
 * phone's ticks, selection and Undo notice.
 */

/** The subtasks that go with `deleting`, not counting any of them. */
export function subtasksDeletedWith(
  tasks: readonly TaskSelectDecoded[],
  deleting: readonly Pick<TaskSelectDecoded, "id">[]
): number {
  const ids = new Set(deleting.map((task) => task.id));
  return tasks.filter(
    (task) =>
      task.parentTaskId !== null &&
      ids.has(task.parentTaskId) &&
      !ids.has(task.id)
  ).length;
}

/**
 * The open subtasks of each of `finishing` that aren't being finished
 * themselves, by parent. Only parents with any are in it.
 */
export function openSubtasksOf(
  tasks: readonly TaskSelectDecoded[],
  finishing: readonly Pick<TaskSelectDecoded, "id">[]
): Map<string, TaskSelectDecoded[]> {
  const ids = new Set(finishing.map((task) => task.id));
  const open = new Map<string, TaskSelectDecoded[]>();
  for (const task of tasks) {
    const parentId = task.parentTaskId;
    if (
      parentId === null ||
      !ids.has(parentId) ||
      ids.has(task.id) ||
      task.status === "done"
    ) {
      continue;
    }
    open.set(parentId, [...(open.get(parentId) ?? []), task]);
  }
  return open;
}

/**
 * A task being marked done, and the open subtasks its write finishes with
 * it (`completeOpenSubtasks`), if any.
 */
export interface Completion {
  subtasks: TaskSelectDecoded[];
  task: TaskSelectDecoded;
}

/** The Undo notice's words: "Completed “Outline”", "Completed 3 tasks and 2 subtasks". */
export function completedMessage(completions: readonly Completion[]): string {
  const [first] = completions;
  const subtaskCount = completions.reduce(
    (count, completion) => count + completion.subtasks.length,
    0
  );
  const tasks =
    completions.length === 1 && first
      ? `“${first.task.title}”`
      : `${completions.length} tasks`;
  if (subtaskCount === 0) {
    return `Completed ${tasks}`;
  }
  return `Completed ${tasks} and ${plural(subtaskCount, "subtask")}`;
}
