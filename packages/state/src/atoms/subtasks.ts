import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { atom, useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { atomFamily } from "jotai-family";
import { subtaskProgressByParent } from "../subtasks";
import { tasksQueryAtom } from "./tasks";

const progressByParentAtom = atom((get) =>
  subtaskProgressByParent(get(tasksQueryAtom).data ?? [])
);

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
