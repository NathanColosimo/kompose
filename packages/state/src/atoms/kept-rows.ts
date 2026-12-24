import type { Task } from "@kompose/api/routers/task/contract";
import { atom } from "jotai";
import { selectAtom } from "jotai/utils";
import { atomFamily } from "jotai-family";
import { Temporal } from "temporal-polyfill";
import { subtasksOf } from "../subtasks";
import { nowZonedDateTimeAtom } from "./current-date";
import { tasksQueryAtom } from "./tasks";

export const tasksByIdAtom = atom(
  (get) =>
    new Map(get(tasksQueryAtom).data?.map((task) => [task.id, task] as const))
);

/**
 * A task as it is now, for a list's row to show. One that's been deleted is
 * as it was last, for the row that stays while its editor is open.
 */
export const taskAtomFamily = atomFamily((taskId: string) =>
  selectAtom<Map<string, Task>, Task | undefined>(
    tasksByIdAtom,
    (tasks, before) => tasks.get(taskId) ?? before
  )
);

/** A task's subtasks, as they were last once it's been deleted. */
export const subtasksAtomFamily = atomFamily((taskId: string) =>
  selectAtom<Map<string, Task>, Task[]>(tasksByIdAtom, (tasks, before = []) =>
    tasks.has(taskId) ? subtasksOf([...tasks.values()], taskId) : before
  )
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
  if (kept.size === 0) {
    return tasks;
  }
  const placed = tasks.map((task) => kept.get(task.id) ?? task);
  const deleted = [...kept.values()].filter(
    ({ id }) => !get(tasksByIdAtom).has(id)
  );
  return deleted.length === 0
    ? placed
    : // The order the server lists them in.
      [...placed, ...deleted].sort(
        (a, b) =>
          Temporal.Instant.compare(b.createdAt, a.createdAt) ||
          (a.id < b.id ? -1 : 1)
      );
});

/**
 * The time the lists go by. It stands still while a row is kept, or a planned
 * task would turn overdue, and move, when it ends.
 */
export const listedNowAtom = selectAtom(
  atom((get) => ({
    isKept: get(keptRowsAtom).size > 0,
    now: get(nowZonedDateTimeAtom),
  })),
  ({ isKept, now }, before?: Temporal.ZonedDateTime) =>
    (isKept && before) || now
);
