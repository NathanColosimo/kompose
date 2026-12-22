import { expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import { stateConfigAtom } from "@kompose/state/config";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactElement } from "react";
import { useState } from "react";
import type { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import type { TaskEdits } from "./use-task-editor";

// The native workspace ships React DOM without its optional type package.
const render: (tree: ReactElement) => string =
  require("react-dom/server").renderToStaticMarkup;

const alert = mock<typeof Alert.alert>();
mock.module("react-native", () => ({ Alert: { alert }, Keyboard: {} }));
mock.module("expo-router", () => ({
  router: {},
  useNavigationContainerRef: mock(),
}));
const { draftFromTask, newTaskDraft, useTaskEditor } = await import(
  "./use-task-editor"
);

const now = Temporal.Now.instant();
const trip: Task = {
  ...newTaskDraft({
    dueDate: null,
    startDate: null,
    startTime: null,
    tagIds: [],
  }),
  completedAt: null,
  createdAt: now,
  description: "- [ ] Book the ferry\n- [ ] Pack",
  id: "trip",
  isException: false,
  parentTaskId: null,
  seriesMasterId: null,
  subtaskPosition: 0,
  tags: [],
  updatedAt: now,
  userId: "user",
};

let makeSubtask: ReturnType<typeof useTaskEditor>["makeSubtask"];
let updateTask: ReturnType<typeof useTaskMutations>["updateTask"];
function Editor() {
  ({ updateTask } = useTaskMutations());
  ({ makeSubtask } = useTaskEditor({
    editsState: useState<TaskEdits>({}),
    initialDraft: draftFromTask(trip),
    onClose: () => undefined,
    reading: null,
    task: trip,
  }));
  return null;
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 1));

/** Makes "Book the ferry" a subtask, with the answer to its create to come. */
async function moveFerry() {
  const created = Promise.withResolvers<Task[]>();
  const writes: [string | undefined, unknown][] = [];
  const client = new QueryClient();
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, [trip]);
  const store = createStore();
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call(path, input) {
        const method = path.at(-1);
        writes.push([method, input]);
        return method === "create" ? created.promise : Promise.resolve([]);
      },
    }),
  });
  alert.mockClear();
  render(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <Editor />
      </QueryClientProvider>
    </Provider>
  );
  makeSubtask?.({ done: false, text: "Book the ferry" }, "- [ ] Pack");
  await settled();
  return { created, writes };
}

test("an item stays on the saved checklist until its subtask is in", async () => {
  const { created, writes } = await moveFerry();
  expect(writes.map(([method]) => method)).toEqual(["create"]);
  updateTask.mutate({
    id: "trip",
    scope: "this",
    task: { description: "- [ ] Book the ferry\n- [x] Pack" },
  });
  await settled();
  created.resolve([]);
  await settled();
  expect(writes[2]).toEqual([
    "update",
    { id: "trip", scope: "this", task: { description: "- [x] Pack" } },
  ]);
});

test("an item whose subtask fails is never taken off the saved checklist", async () => {
  const { created, writes } = await moveFerry();
  created.reject(new Error("fetch failed: offline"));
  await settled();
  expect(alert.mock.lastCall?.[0]).toBe(
    "Couldn't make “Book the ferry” a subtask"
  );
  expect(writes.map(([method]) => method)).not.toContain("update");
});
