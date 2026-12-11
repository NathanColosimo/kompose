import type { AppRouterClient } from "@kompose/api/routers/index";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { taskSelectCodec } from "@kompose/api/routers/task/contract";
import { atomWithQuery } from "jotai-tanstack-query";
import { getStateConfig } from "../config";

export const TASKS_QUERY_KEY = ["tasks", "list"] as const;

/** Each task as the server last sent it, and what it decoded to. */
let decoded = new Map<string, { sent: string; task: TaskSelectDecoded }>();

/**
 * A task the server sends unchanged keeps the object it decoded to before.
 * Every write refetches the whole list (and its realtime echo does again),
 * and new objects for all of it drew every task row and calendar block again.
 */
function decodeTasks(sent: { id: string }[]): TaskSelectDecoded[] {
  const next = new Map<string, { sent: string; task: TaskSelectDecoded }>();
  const tasks = sent.map((raw) => {
    const json = JSON.stringify(raw);
    const kept = decoded.get(raw.id);
    const task = kept?.sent === json ? kept.task : taskSelectCodec.parse(raw);
    next.set(raw.id, { sent: json, task });
    return task;
  });
  decoded = next;
  return tasks;
}

/** Tasks query shared by the atom below and `useTasks`. */
export function tasksQueryOptions(orpc: AppRouterClient) {
  return {
    queryFn: async () => decodeTasks(await orpc.tasks.list()),
    queryKey: TASKS_QUERY_KEY,
    staleTime: 1000 * 60 * 5,
  };
}

export const tasksQueryAtom = atomWithQuery((get) =>
  tasksQueryOptions(getStateConfig(get).orpc)
);
