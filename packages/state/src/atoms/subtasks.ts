import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { atom, useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { atomFamily } from "jotai-family";
import { tasksQueryAtom } from "./tasks";

/** Subtasks done out of all, for each parent that has any. */
const progressByParentAtom = atom((get) => {
  const progress = new Map<string, { done: number; total: number }>();
  for (const task of get(tasksQueryAtom).data ?? []) {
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
});

/**
 * A parent's subtasks done out of all, or null for a task without any.
 * Each row reads its own, so a change to one task doesn't redraw every row.
 */
export const subtaskProgressAtomFamily = atomFamily((parentId: string) =>
  selectAtom(
    progressByParentAtom,
    (progress) => progress.get(parentId) ?? null,
    (a, b) => a?.done === b?.done && a?.total === b?.total
  )
);

const titlesByIdAtom = atom(
  (get) =>
    new Map(
      (get(tasksQueryAtom).data ?? []).map((task) => [task.id, task.title])
    )
);

const taskTitleAtomFamily = atomFamily((id: string | null) =>
  selectAtom(titlesByIdAtom, (titles) =>
    id === null ? null : (titles.get(id) ?? null)
  )
);

/**
 * What a task's row or block shows of its subtasks: a parent's progress, or
 * a subtask's parent's title (null until the parent loads).
 */
export interface SubtaskFacts {
  parentTitle: string | null;
  progress: { done: number; total: number } | null;
}

export function useSubtaskFacts(
  task: Pick<TaskSelectDecoded, "id" | "parentTaskId">
): SubtaskFacts {
  return {
    parentTitle: useAtomValue(taskTitleAtomFamily(task.parentTaskId)),
    progress: useAtomValue(subtaskProgressAtomFamily(task.id)),
  };
}

/**
 * Every task's `SubtaskFacts`, for a list that draws its tasks in one loop,
 * such as a calendar day's blocks, where each can't read its own.
 */
export const subtaskFactsAtom = atom((get) => {
  const progress = get(progressByParentAtom);
  const titles = get(titlesByIdAtom);
  return (
    task: Pick<TaskSelectDecoded, "id" | "parentTaskId">
  ): SubtaskFacts => ({
    parentTitle:
      task.parentTaskId === null
        ? null
        : (titles.get(task.parentTaskId) ?? null),
    progress: progress.get(task.id) ?? null,
  });
});
