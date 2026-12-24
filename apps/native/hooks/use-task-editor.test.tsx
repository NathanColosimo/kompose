import { expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import { withoutItem } from "@kompose/state/checklist";
import { stateConfigAtom } from "@kompose/state/config";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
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
/** Whether ✓ was lit, in each drawing. */
let lit: boolean[];
let updateTask: ReturnType<typeof useTaskMutations>["updateTask"];
/** The route: its copy of the task is drawn a moment after the list's. */
function Page({ edits }: { edits: TaskEdits }) {
  const { data = [] } = useTasksQuery();
  return (
    <Editor edits={edits} task={data.find(({ id }) => id === "trip") ?? trip} />
  );
}
function Editor({ edits, task }: { edits: TaskEdits; task: Task }) {
  ({ updateTask } = useTaskMutations());
  editor = useTaskEditor({
    editsState: useState(edits),
    initialDraft: draftFromTask(task),
    onClose: () => undefined,
    reading: null,
    task,
  });
  lit.push(editor.hasChanges);
  return null;
}

/** The answer to every update. */
let updated: Promise<Task[]>;
/** Turns, not a time: a step (an answer, a save) takes one or two, however slow. */
async function settled(turns = 10) {
  await new Promise((resolve) => setTimeout(resolve));
  if (turns > 1) {
    await settled(turns - 1);
  }
}

/** Opens a task's page, with the answers to its creates to come. */
async function open(opened = trip, edits: TaskEdits = {}) {
  const created = Promise.withResolvers<Task[]>();
  const writes: [string | undefined, unknown][] = [];
  let server = opened;
  const client = new QueryClient();
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, [opened]);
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
          return updated.then((tasks) => {
            server = { ...server, ...task };
            return tasks;
          });
        }
        return method === "create" ? created.promise : Promise.resolve([]);
      },
    }),
  });
  alert.mockClear();
  lit = [];
  updated = Promise.resolve([]);
  createRoot({ addEventListener: mock(), nodeType: 9 }).render(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <Page edits={edits} />
      </QueryClientProvider>
    </Provider>
  );
  await settled();
  /** What an agent or another device writes. */
  const change = async (task: Partial<Task>) => {
    server = { ...server, ...task };
    await client.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
    await settled();
  };
  return { change, created, writes };
}

const tick = (text: string) =>
  editor.arrangeChecklist(
    editor.draft.description.replace(`[ ] ${text}`, `[x] ${text}`)
  );

/** Makes an item a subtask. */
async function move(text: string) {
  editor.makeSubtask?.(
    { done: false, text },
    withoutItem(editor.draft.description, { done: false, text })
  );
  await settled();
}

test("an item stays on the saved checklist until its subtask is in", async () => {
  const { created, writes } = await open();
  await move("Book the ferry");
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
  const { created, writes } = await open();
  await move("Book the ferry");
  created.reject(new Error("fetch failed: offline"));
  await settled();
  expect(alert.mock.lastCall?.[0]).toBe(
    "Couldn't make “Book the ferry” a subtask"
  );
  expect(writes.map(([method]) => method)).not.toContain("update");
});

test("two neighbours whose subtasks fail come back in order", async () => {
  const { created } = await open();
  await move("Book the ferry");
  await move("Pack");
  created.reject(new Error("fetch failed: offline"));
  await settled();
  expect(editor.draft.description).toBe(trip.description ?? "");
  expect(editor.hasChanges).toBe(false);
});

test("an item never saved stays an unsaved change until its subtask is in", async () => {
  const description = `${trip.description}\n- [ ] Buy tape`;
  const { created } = await open(trip, { description });
  await move("Buy tape");
  expect(editor.draft.description).toBe(trip.description ?? "");
  // Leaving asks about it, and ✓ saves it.
  expect(editor.hasChanges).toBe(true);
  created.reject(new Error("fetch failed: offline"));
  await settled();
  expect(editor.draft.description).toBe(description);
});

test.each([
  { description: trip.description, what: "the app" },
  { description: "* [ ] Book the ferry\n* [ ] Pack\nNotes", what: "an agent" },
])(
  "a tick and a new subtask never light ✓ on a list $what wrote",
  async ({ description }) => {
    const { created, writes } = await open({ ...trip, description });
    editor.arrangeChecklist(
      editor.draft.description.replace("[ ] Pack", "[x] Pack")
    );
    await settled();
    await move("Book the ferry");
    created.resolve([]);
    await settled();
    expect(writes.map(([method]) => method)).toEqual([
      "update",
      "create",
      "update",
    ]);
    expect(lit).not.toContain(true);
  }
);

test("a tick that couldn't be saved stays for ✓, with a title typed meanwhile", async () => {
  await open();
  const answer = Promise.withResolvers<Task[]>();
  updated = answer.promise;
  tick("Pack");
  await settled();
  editor.updateDraft((current) => ({ ...current, title: "Trip to Oslo" }));
  answer.reject(new Error("fetch failed: offline"));
  await settled();
  expect(editor.draft).toMatchObject({
    description: "- [ ] Book the ferry\n- [x] Pack",
    title: "Trip to Oslo",
  });
  expect(editor.hasChanges).toBe(true);
});

test.each([
  {
    edit: async () => tick("Pack"),
    what: "a tick",
  },
  {
    edit: async ({ created }: Awaited<ReturnType<typeof open>>) => {
      await move("Pack");
      created.resolve([]);
    },
    what: "a new subtask",
  },
  {
    edit: async ({ created }: Awaited<ReturnType<typeof open>>) => {
      await move("Book the ferry");
      tick("Pack");
      await settled();
      created.reject(new Error("fetch failed: offline"));
    },
    what: "a tick and a subtask that failed",
  },
  {
    edit: async () => {
      editor.updateDraft((current) => ({ ...current, title: "Trip to" }));
      await settled();
      editor.updateDraft((current) => ({ ...current, title: trip.title }));
    },
    what: "a title typed and set back",
  },
])("the page follows the task after $what", async ({ edit }) => {
  const opened = await open();
  await edit(opened);
  await settled();
  const written = {
    description: "- [ ] Book the ferry\n- [ ] Passports\n\nFrom an agent",
    title: "Trip to Oslo",
  };
  await opened.change(written);
  expect(editor.draft).toMatchObject(written);
  expect(editor.hasChanges).toBe(false);
});

test("words typed while a tick is on its way stay to be saved", async () => {
  const { change } = await open();
  tick("Pack");
  const typed = "- [ ] Book the ferry\n- [x] Pack\n\nTwo cabins";
  editor.updateDraft((current) => ({ ...current, description: typed }));
  await settled();
  await change({ title: "Trip to Oslo" });
  expect(editor.draft.description).toBe(typed);
  expect(editor.hasChanges).toBe(true);
});

test("saving a new title keeps the item another device added after a tick", async () => {
  const { change, writes } = await open();
  tick("Pack");
  editor.updateDraft((current) => ({ ...current, title: "Trip to Oslo" }));
  await settled();
  const description = "- [ ] Book the ferry\n- [x] Pack\n- [ ] Passports";
  await change({ description });
  editor.save();
  await settled();
  expect(writes.at(-1)).toMatchObject([
    "update",
    { task: { description, title: "Trip to Oslo" } },
  ]);
});
