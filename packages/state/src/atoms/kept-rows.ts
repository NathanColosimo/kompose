import type { Task } from "@kompose/api/routers/task/contract";
import { atom } from "jotai";
import { atomFamily } from "jotai-family";
import { tasksQueryAtom } from "./tasks";

const tasksByIdAtom = atom(
  (get) =>
    new Map(get(tasksQueryAtom).data?.map((task) => [task.id, task] as const))
);

/** A task as it is now, for a list's row to show. */
export const taskAtomFamily = atomFamily((taskId: string) =>
  atom((get) => get(tasksByIdAtom).get(taskId))
);

/**
 * Tasks whose rows stay where they are for now, by ID: each as it was when
 * the lists last placed it.
 */
export const keptRowsAtom = atom<ReadonlyMap<string, Task>>(new Map());

/**
 * The tasks as the lists place them. A list made from the tasks query
 * instead would lose a ticked row at once.
 */
export const listedTasksAtom = atom((get) => {
  const tasks = get(tasksQueryAtom).data ?? [];
  const kept = get(keptRowsAtom);
  return kept.size === 0
    ? tasks
    : tasks.map((task) => kept.get(task.id) ?? task);
});
