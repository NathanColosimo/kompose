import { expect, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { createORPCClient } from "@orpc/client";
import { QueryClient } from "@tanstack/query-core";
import { createStore } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import { Temporal } from "temporal-polyfill";
import { stateConfigAtom } from "../config";
import { subtaskFactsAtom } from "./subtasks";
import { TASKS_QUERY_KEY } from "./tasks";

const created = Temporal.Instant.from("2026-12-01T09:00:00Z");

function makeTask(overrides: Partial<TaskSelectDecoded>): TaskSelectDecoded {
  return {
    completedAt: null,
    createdAt: created,
    description: null,
    dueDate: null,
    durationMinutes: 30,
    id: "task",
    isException: false,
    links: [],
    parentTaskId: null,
    recurrence: null,
    seriesMasterId: null,
    startDate: null,
    startTime: null,
    status: "todo",
    subtaskPosition: 0,
    tags: [],
    title: "Task",
    updatedAt: created,
    userId: "user",
    ...overrides,
  };
}

test("gives each task its subtask progress or its parent's title", () => {
  const project = makeTask({ id: "project", title: "English project 4" });
  const outline = makeTask({
    id: "outline",
    parentTaskId: "project",
    status: "done",
  });
  const call = makeTask({ id: "call", parentTaskId: "project" });
  const orphan = makeTask({ id: "orphan", parentTaskId: "not-loaded" });

  const store = createStore();
  const queryClient = new QueryClient();
  queryClient.setQueryData(TASKS_QUERY_KEY, [project, outline, call, orphan]);
  store.set(queryClientAtom, queryClient);
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: () => new Promise<never>(() => undefined),
    }),
  });

  const factsOf = store.get(subtaskFactsAtom);
  expect(factsOf(project)).toEqual({
    parentTitle: null,
    progress: { done: 1, total: 2 },
  });
  expect(factsOf(call)).toEqual({
    parentTitle: "English project 4",
    progress: null,
  });
  // Until its parent loads, a subtask names none.
  expect(factsOf(orphan)).toEqual({ parentTitle: null, progress: null });
});
