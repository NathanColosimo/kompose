import { expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import { withoutItem } from "@kompose/state/checklist";
import { stateConfigAtom } from "@kompose/state/config";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { useState } from "react";
import type { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import type { TaskEdits } from "./use-task-editor";

// React DOM needs only an event target because no host views are drawn. The
// native workspace ships it without its optional type package.
Reflect.set(globalThis, "window", { HTMLIFrameElement: class {} });
const createRoot: (container: object) => { render: (tree: ReactNode) => void } =
  require("react-dom/client").createRoot;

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

let editor: ReturnType<typeof useTaskEditor>;
let updateTask: ReturnType<typeof useTaskMutations>["updateTask"];
function Editor({ edits }: { edits: TaskEdits }) {
  ({ updateTask } = useTaskMutations());
  editor = useTaskEditor({
    editsState: useState(edits),
    initialDraft: draftFromTask(trip),
    onClose: () => undefined,
    reading: null,
    task: trip,
  });
  return null;
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Makes an item a subtask, with the answer to its create to come. */
async function move(text: string, edits: TaskEdits = {}) {
  const created = Promise.withResolvers<Task[]>();
  const writes: [string | undefined, unknown][] = [];
  let server = trip;
  const client = new QueryClient();
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, [trip]);
  const store = createStore();
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call(path, input) {
        const method = path.at(-1);
        if (method === "list") {
          return Promise.resolve([server]);
        }
        if (method === "get") {
          return Promise.resolve(server);
        }
        writes.push([method, input]);
        if (method === "update") {
          const { task } = input as { task: Pick<Task, "description"> };
          server = { ...server, ...task };
        }
        return method === "create" ? created.promise : Promise.resolve([]);
      },
    }),
  });
  alert.mockClear();
  createRoot({ addEventListener: mock(), nodeType: 9 }).render(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <Editor edits={edits} />
      </QueryClientProvider>
    </Provider>
  );
  await settled();
  editor.makeSubtask?.(
    { done: false, text },
    withoutItem(editor.draft.description, { done: false, text })
  );
  await settled();
  return { created, writes };
}

test("an item stays on the saved checklist until its subtask is in", async () => {
  const { created, writes } = await move("Book the ferry");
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
  const { created, writes } = await move("Book the ferry");
  created.reject(new Error("fetch failed: offline"));
  await settled();
  expect(alert.mock.lastCall?.[0]).toBe(
    "Couldn't make “Book the ferry” a subtask"
  );
  expect(writes.map(([method]) => method)).not.toContain("update");
});

test("two neighbours whose subtasks fail come back in order", async () => {
  const { created } = await move("Book the ferry");
  editor.makeSubtask?.({ done: false, text: "Pack" }, "");
  await settled();
  created.reject(new Error("fetch failed: offline"));
  await settled();
  expect(editor.draft.description).toBe(trip.description ?? "");
  expect(editor.hasChanges).toBe(false);
});

test("an item never saved stays an unsaved change until its subtask is in", async () => {
  const description = `${trip.description}\n- [ ] Buy tape`;
  const { created } = await move("Buy tape", { description });
  expect(editor.draft.description).toBe(trip.description ?? "");
  // Leaving asks about it, and ✓ saves it.
  expect(editor.hasChanges).toBe(true);
  created.reject(new Error("fetch failed: offline"));
  await settled();
  expect(editor.draft.description).toBe(description);
});
