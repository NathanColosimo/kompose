import type { AppRouterClient } from "@kompose/api/routers/index";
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

/** What a task's row or block shows of subtasks. */
export interface SubtaskFacts {
  /** Of its own subtasks, how many are done. */
  done: number;
  /** A subtask's parent's title. */
  parentTitle?: string;
  total: number;
}

const sameFacts = (a?: SubtaskFacts, b?: SubtaskFacts) =>
  a?.done === b?.done &&
  a?.total === b?.total &&
  a?.parentTitle === b?.parentTitle;

/**
 * Every task's `SubtaskFacts` by ID, for what draws many tasks at once. The
 * same map while none of them change, as every day of the calendar reads it.
 */
export const subtaskFactsAtom = selectAtom(
  tasksQueryAtom,
  ({ data }) => {
    const tasks = data ?? [];
    const titles = new Map(tasks.map((task) => [task.id, task.title]));
    const facts = new Map<string, SubtaskFacts>();
    for (const { id, parentTaskId, status } of tasks) {
      if (parentTaskId === null) {
        continue;
      }
      facts.set(id, {
        done: 0,
        parentTitle: titles.get(parentTaskId),
        total: 0,
      });
      const parent = facts.get(parentTaskId);
      facts.set(parentTaskId, {
        done: (parent?.done ?? 0) + (status === "done" ? 1 : 0),
        total: (parent?.total ?? 0) + 1,
      });
    }
    return facts;
  },
  (a, b) =>
    a.size === b.size &&
    [...a].every(([id, facts]) => sameFacts(facts, b.get(id)))
);

/**
 * A task's `SubtaskFacts`, undefined for one that neither has subtasks nor
 * is one. Each row reads its own, so a write to one task doesn't draw every
 * row again.
 */
export const subtaskFactsAtomFamily = atomFamily((taskId: string) =>
  selectAtom(subtaskFactsAtom, (facts) => facts.get(taskId), sameFacts)
);
