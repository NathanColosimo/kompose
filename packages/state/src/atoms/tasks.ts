import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task, TaskList } from "@kompose/api/routers/task/contract";
import type { QueryClient, QueryFunctionContext } from "@tanstack/react-query";
import { atom } from "jotai";
import { atomFamily } from "jotai-family";
import { atomWithQuery } from "jotai-tanstack-query";
import { selectAtom } from "jotai/utils";
import { getStateConfig } from "../config";

export const TASK_WRITE_KEY = ["tasks", "write"] as const;
export const TASKS_QUERY_KEY = ["tasks", "list"] as const;

/** Tasks query shared by the atom below and `useTasksQuery`. */
export function tasksQueryOptions(orpc: AppRouterClient) {
  return {
    queryFn: async ({ client }: QueryFunctionContext) => {
      const list = await orpc.tasks.list();
      // A refetch can finish between queued saves. Keep the pending edits
      // until the last save refreshes the list.
      return client.isMutating({ mutationKey: TASK_WRITE_KEY })
        ? (client.getQueryData<TaskList>(TASKS_QUERY_KEY) ?? list)
        : list;
    },
    queryKey: TASKS_QUERY_KEY,
    staleTime: 1000 * 60 * 5,
  };
}

/** The cached tasks, for code that a change to them shouldn't draw again. */
export const cachedTasks = (queryClient: QueryClient) =>
  queryClient.getQueryData<TaskList>(TASKS_QUERY_KEY)?.tasks;

/** Changes the cached tasks, once they were read. */
export function changeTasks(
  queryClient: QueryClient,
  change: (tasks: Task[]) => Task[]
) {
  queryClient.setQueryData<TaskList>(
    TASKS_QUERY_KEY,
    (list) => list && { ...list, tasks: change(list.tasks) }
  );
}

export const tasksQueryAtom = atomWithQuery((get) => ({
  ...tasksQueryOptions(getStateConfig(get).orpc),
  select: ({ tasks }: TaskList) => tasks,
}));

/** What a task's row shows of subtasks. */
export interface SubtaskFacts {
  /** Of its own subtasks, how many are done. */
  done: number;
  /** A subtask's parent's title. */
  parentTitle?: string;
  total: number;
}

/** Facts by ID for subtasks and their parents. */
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
