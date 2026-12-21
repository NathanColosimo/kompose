import type { AppRouterClient } from "@kompose/api/routers/index";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { atomWithQuery } from "jotai-tanstack-query";
import { getStateConfig } from "../config";

export const TASKS_QUERY_KEY = ["tasks", "list"] as const;

/** Each task the server last sent, and its JSON. */
let lastSent = new Map<string, { json: string; task: TaskSelectDecoded }>();

/**
 * A task the server sends unchanged keeps the object it had before, wherever
 * it now is in the list. Every write refetches the whole list (and its
 * realtime echo does again), and new objects for all of it drew every task
 * row and calendar block again.
 */
function keepUnchangedTasks(sent: TaskSelectDecoded[]): TaskSelectDecoded[] {
  const next = new Map<string, { json: string; task: TaskSelectDecoded }>();
  const tasks = sent.map((sentTask) => {
    const json = JSON.stringify(sentTask);
    const kept = lastSent.get(sentTask.id);
    const task = kept?.json === json ? kept.task : sentTask;
    next.set(task.id, { json, task });
    return task;
  });
  lastSent = next;
  return tasks;
}

/** Tasks query shared by the atom below and `useTasks`. */
export function tasksQueryOptions(orpc: AppRouterClient) {
  return {
    queryFn: async () => keepUnchangedTasks(await orpc.tasks.list()),
    queryKey: TASKS_QUERY_KEY,
    staleTime: 1000 * 60 * 5,
  };
}

export const tasksQueryAtom = atomWithQuery((get) =>
  tasksQueryOptions(getStateConfig(get).orpc)
);
