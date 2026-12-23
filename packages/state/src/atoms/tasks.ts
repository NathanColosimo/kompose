import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import type { Atom } from "jotai";
import { atom } from "jotai";
import { selectAtom } from "jotai/utils";
import { atomFamily } from "jotai-family";
import { atomWithQuery } from "jotai-tanstack-query";
import { getStateConfig } from "../config";

export const TASKS_QUERY_KEY = ["tasks", "list"] as const;

/** Tasks query shared by the atom below and `useTasksQuery`. */
export function tasksQueryOptions(orpc: AppRouterClient) {
  return {
    queryFn: () => orpc.tasks.list(),
    queryKey: TASKS_QUERY_KEY,
    staleTime: 1000 * 60 * 5,
  };
}

export const tasksQueryAtom = atomWithQuery((get) =>
  tasksQueryOptions(getStateConfig(get).orpc)
);

interface SteadyTasks {
  list: unknown;
  tasks: Task[];
  /** The change each task is placed by, for each day it was on. */
  times: Map<string, Task["updatedAt"]>;
}

const loadedTasksAtom = selectAtom(tasksQueryAtom, ({ data }) => data);

/**
 * The tasks as the open list places them, while `openListAtom` stays the same.
 * Lists put the last changed first, so a task that's edited keeps the time it
 * had when the list first saw it on its day: its row stays where it is until
 * another list is opened, and one that Undo brings back returns there.
 */
export const steadyTasks = (openListAtom: Atom<unknown>) =>
  selectAtom(
    atom((get) => ({
      list: get(openListAtom),
      tasks: get(loadedTasksAtom) ?? [],
    })),
    ({ list, tasks }, before?: SteadyTasks): SteadyTasks => {
      const times = new Map(before && before.list === list ? before.times : []);
      return {
        list,
        tasks: tasks.map((task) => {
          const key = `${task.id} ${task.startDate}`;
          const updatedAt = times.get(key) ?? task.updatedAt;
          times.set(key, updatedAt);
          return updatedAt.equals(task.updatedAt)
            ? task
            : { ...task, updatedAt };
        }),
        times,
      };
    }
  );

/** What a task's row or block shows of subtasks. */
export interface SubtaskFacts {
  /** Of its own subtasks, how many are done. */
  done: number;
  /** A subtask's parent's title. */
  parentTitle?: string;
  total: number;
}

/** Every task's `SubtaskFacts` by ID, for what draws many tasks at once. */
export const subtaskFactsAtom = atom((get) => {
  const tasks = get(tasksQueryAtom).data ?? [];
  const titles = new Map(tasks.map((task) => [task.id, task.title]));
  const facts = new Map<string, SubtaskFacts>();
  for (const { id, parentTaskId, status } of tasks) {
    if (parentTaskId === null) {
      continue;
    }
    facts.set(id, { done: 0, parentTitle: titles.get(parentTaskId), total: 0 });
    const parent = facts.get(parentTaskId);
    facts.set(parentTaskId, {
      done: (parent?.done ?? 0) + (status === "done" ? 1 : 0),
      total: (parent?.total ?? 0) + 1,
    });
  }
  return facts;
});

/**
 * A task's `SubtaskFacts`, undefined for one that neither has subtasks nor
 * is one. Each row reads its own, so a write to one task doesn't draw every
 * row again.
 */
export const subtaskFactsAtomFamily = atomFamily((taskId: string) =>
  selectAtom(
    subtaskFactsAtom,
    (facts) => facts.get(taskId),
    (a, b) =>
      a?.done === b?.done &&
      a?.total === b?.total &&
      a?.parentTitle === b?.parentTitle
  )
);
