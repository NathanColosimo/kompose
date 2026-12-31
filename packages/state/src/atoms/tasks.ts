import type { AppRouterClient } from "@kompose/api/routers/index";
import type { TaskListParams } from "@kompose/api/routers/task/contract";
import type { QueryFunctionContext } from "@tanstack/react-query";
import { atom } from "jotai";
import { selectAtom } from "jotai/utils";
import { atomFamily } from "jotai-family";
import { atomWithQuery } from "jotai-tanstack-query";
import { getStateConfig } from "../config";

export const TASK_WRITE_KEY = ["tasks", "write"] as const;
export const TASKS_QUERY_KEY = ["tasks", "list"] as const;

/**
 * Tasks query shared by the atom below and `useTasksQuery`, and with `days`
 * the one a calendar far from today reads.
 */
export function tasksQueryOptions(
  orpc: AppRouterClient,
  days?: Pick<TaskListParams, "startDateMax" | "startDateMin">
) {
  return {
    queryFn: async ({ client, queryKey }: QueryFunctionContext) => {
      const tasks = await orpc.tasks.list({ params: days });
      // A refetch can finish between queued saves. Keep the pending edits
      // until the last save refreshes the list.
      return client.isMutating({ mutationKey: TASK_WRITE_KEY })
        ? (client.getQueryData<typeof tasks>(queryKey) ?? tasks)
        : tasks;
    },
    queryKey: days ? [...TASKS_QUERY_KEY, days] : TASKS_QUERY_KEY,
    staleTime: 1000 * 60 * 5,
  };
}

export const tasksQueryAtom = atomWithQuery((get) =>
  tasksQueryOptions(getStateConfig(get).orpc)
);

/** What a task's row shows of subtasks. */
export interface SubtaskFacts {
  /** Of its own subtasks, how many are done. */
  done: number;
  /** A subtask's parent's title. */
  parentTitle?: string;
  total: number;
}

/** Every task's `SubtaskFacts` by ID. */
const subtaskFactsAtom = atom((get) => {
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
