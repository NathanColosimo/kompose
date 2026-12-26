import { expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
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
import type { EventEdits } from "@/components/calendar/calendar-editor-types";
import type { TaskEdits } from "@/hooks/use-task-editor";

// The native workspace ships React DOM without its optional type package.
const render: (tree: ReactElement) => string =
  require("react-dom/server").renderToStaticMarkup;

const alert = mock<typeof Alert.alert>();
mock.module("react-native", () => ({
  Alert: { alert },
  Keyboard: { dismiss: mock() },
}));
const back = mock();
const push = mock();
let pages: { params: { id: string } }[] = [];
let built: typeof pages = [];
const otherPage = { params: { id: "other" } };
mock.module("expo-router", () => ({
  router: { back, push },
  useNavigationContainerRef: () => ({
    getCurrentOptions: () => ({ presentation: "formSheet" }),
    getRootState: () => ({
      routes: [
        { state: { index: pages.length - 1, routes: [...pages, ...built] } },
      ],
    }),
  }),
}));
mock.module("@/lib/auth-client", () => ({
  authClient: {
    $store: { atoms: { session: { get: () => ({ data: null }) } } },
  },
}));
const { newEventDraft, useEventEditor } = await import(
  "@/hooks/use-event-editor"
);
const { draftFromTask, newTaskDraft, useTaskEditor } = await import(
  "@/hooks/use-task-editor"
);
const { failedAddAtom } = await import("./failed-add");

const day = Temporal.PlainDate.from("2026-11-09");
const calendar = { accountId: "account", calendarId: "calendar" };
const without = new Set(["repeat"]);
const reading = {
  linkMeta: {},
  parse: { status: "done" as const, task: null },
  resolve: () => Promise.resolve(null),
  without,
};

type OnCreate = (
  added: unknown,
  created: Promise<unknown>,
  takeBack: () => void
) => void;

const task = {
  edits: { description: "Two seats", title: "Book the ferry" },
  initialDraft: newTaskDraft({
    dueDate: null,
    startDate: day,
    startTime: null,
    tagIds: [],
  }),
  kind: "task" as const,
  parentTaskId: "trip",
  without,
};
let changeTask: ReturnType<typeof useTaskMutations>["updateTaskOrAsk"];
function NewTask({
  failedId,
  onCreate,
}: {
  failedId?: string;
  onCreate?: OnCreate;
}) {
  ({ updateTaskOrAsk: changeTask } = useTaskMutations());
  ({ save } = useTaskEditor({
    ...task,
    failedId,
    editsState: useState<TaskEdits>(task.edits),
    onClose: () => undefined,
    onCreate,
    reading,
    task: null,
  }));
  return null;
}

let hasChanges: boolean;
function TaskPage({ task: opened }: { task: Task }) {
  ({ hasChanges, save } = useTaskEditor({
    editsState: useState<TaskEdits>({}),
    initialDraft: draftFromTask(opened),
    onClose: () => undefined,
    reading: null,
    task: opened,
  }));
  return null;
}

const event = {
  edits: { description: "Bring the slides", summary: "Standup" },
  initialDraft: newEventDraft(calendar, day, 540),
  kind: "event" as const,
  without,
};
function NewEvent({ onCreate }: { onCreate?: OnCreate }) {
  ({ save } = useEventEditor({
    ...event,
    editsState: useState<EventEdits>(event.edits),
    onClose: () => undefined,
    onCreate: (added, _title, created, takeBack) =>
      onCreate?.(added, created, takeBack),
    reading,
  }));
  return null;
}

function draw(
  {
    client,
    store,
  }: { client: QueryClient; store: ReturnType<typeof createStore> },
  editor: ReactElement
) {
  render(
    <Provider store={store}>
      <QueryClientProvider client={client}>{editor}</QueryClientProvider>
    </Provider>
  );
}

let save: () => void;
let isOnline = false;
/** Adds what an editor holds while every request fails. */
function failToAdd(editor: ReactElement) {
  const calls: { input: { id: string }; name: string | undefined }[] = [];
  const client = new QueryClient();
  isOnline = false;
  pages = [];
  built = [];
  const notifyError = mock();
  const store = createStore();
  store.set(timezoneAtom, "UTC");
  store.set(stateConfigAtom, {
    notifyError,
    orpc: createORPCClient<AppRouterClient>({
      call(path, input) {
        const sent = input as { id: string };
        calls.push({ input: sent, name: path.at(-1) });
        return isOnline
          ? Promise.resolve([{ ...sent, tags: [] }])
          : Promise.reject(new Error("fetch failed: offline"));
      },
    }),
  });
  alert.mockReset();
  draw({ client, store }, editor);
  save();
  return { calls, client, notifyError, store };
}

test.each([
  { Editor: NewTask, typed: task },
  { Editor: NewEvent, typed: event },
])(
  "a failed add asks, and Keep editing opens it as typed: $typed.kind",
  async ({ Editor, typed }) => {
    const opened = Promise.withResolvers<string>();
    push.mockImplementationOnce(opened.resolve);
    back.mockClear();
    const { calls, notifyError, store } = failToAdd(<Editor />);
    for (const answer of ["Try again", "Keep editing"]) {
      alert.mockImplementationOnce((_title, _message, buttons) => {
        // Nobody presses it before the add counts as failed.
        setTimeout(() =>
          buttons?.find(({ text }) => text === answer)?.onPress?.()
        );
      });
    }
    expect(await opened.promise).toBe("/failed-add");
    expect(calls.filter(({ name }) => name === "create")).toHaveLength(2);
    expect(alert.mock.lastCall?.[1]).toBe(
      "Couldn't reach Kompose. Check your connection and try again."
    );
    expect(store.get(failedAddAtom)).toMatchObject(typed);
    // Said once, and not under the sheet that was open.
    expect(notifyError).not.toHaveBeenCalled();
    expect(back).toHaveBeenCalledTimes(1);
  }
);

test("a failed add opens with what was changed in the task since, and saving it never makes a second one", async () => {
  const opened = Promise.withResolvers<string>();
  push.mockImplementationOnce(opened.resolve);
  const { calls, client, store } = failToAdd(<NewTask />);
  alert.mockImplementationOnce((_title, _message, buttons) =>
    buttons?.find(({ text }) => text === "Keep editing")?.onPress?.()
  );
  const [add] = client.getMutationCache().getAll();
  const failedId =
    (add?.state.variables as { id: string } | undefined)?.id ?? "";
  const changes = {
    startDate: day.add({ days: 1 }),
    title: "Book the night ferry",
  };
  changeTask({
    id: failedId,
    scope: "this",
    task: changes,
  });
  await opened.promise;
  expect(store.get(failedAddAtom)).toEqual({
    ...task,
    edits: { ...task.edits, ...changes },
    failedId,
  });
  await new Promise((resolve) => setTimeout(resolve));
  expect(alert.mock.calls.map(([title]) => title)).toEqual([
    "Couldn't add “Book the night ferry”",
  ]);

  isOnline = true;
  calls.length = 0;
  draw({ client, store }, <NewTask failedId={failedId} />);
  save();
  await new Promise((resolve) => setTimeout(resolve));
  expect(
    calls.filter(({ name }) => name === "create").map(({ input }) => input.id)
  ).toEqual([failedId]);
});

test.each([
  { isBuilt: true, title: "its page is only built, for a press" },
  { isBuilt: false, title: "a change was saved from its page" },
])("Keep editing opens a page when $title", async ({ isBuilt }) => {
  const opened = Promise.withResolvers<void>();
  const { client, store } = failToAdd(<NewTask />);
  const [add] = client.getMutationCache().getAll();
  const { id } = (add?.state.variables ?? { id: "" }) as { id: string };
  if (!isBuilt) {
    changeTask({ id, scope: "this", task: { title: "Book the night ferry" } });
  }
  const itsPage = [{ params: { id } }];
  pages = isBuilt ? [otherPage] : itsPage;
  built = isBuilt ? itsPage : [];
  alert.mockImplementationOnce((_title, _message, buttons) => {
    buttons?.find(({ text }) => text === "Keep editing")?.onPress?.();
    opened.resolve();
  });
  push.mockClear();
  await opened.promise;
  expect(push).toHaveBeenCalledTimes(1);
  expect(store.get(failedAddAtom)).toMatchObject({ failedId: id });
});

test("Keep editing stays on a task's page that's open, and saving adds it", async () => {
  const answered = Promise.withResolvers<void>();
  const { calls, client, store } = failToAdd(<NewTask />);
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, []);
  const created = () =>
    calls.filter(({ name }) => name === "create").map(({ input }) => input);
  alert.mockImplementationOnce((_title, _message, buttons) => {
    pages = [{ params: { id: created()[0]?.id ?? "" } }, otherPage];
    setTimeout(() => {
      buttons?.find(({ text }) => text === "Keep editing")?.onPress?.();
      answered.resolve();
    });
  });
  push.mockClear();
  await answered.promise;
  expect(push).not.toHaveBeenCalled();

  isOnline = true;
  draw(
    { client, store },
    <TaskPage task={{ ...(created()[0] as Task), tags: [] }} />
  );
  expect(hasChanges).toBe(true);
  save();
  await new Promise((resolve) => setTimeout(resolve));
  const [first, again] = created();
  expect(again).toEqual(first);
  expect(client.getQueryData<Task[]>(TASKS_QUERY_KEY)).toMatchObject([
    { id: first?.id, title: "Book the ferry" },
  ]);
});

test.each([
  { Editor: NewTask, kind: "task" },
  { Editor: NewEvent, kind: "event" },
])("a failed add that was undone doesn't ask: $kind", async ({ Editor }) => {
  const settled = Promise.withResolvers();
  failToAdd(
    <Editor
      onCreate={(_added, created, takeBack) => {
        takeBack();
        created.then(settled.resolve, settled.resolve);
      }}
    />
  );
  await settled.promise;
  await new Promise((resolve) => setTimeout(resolve));
  expect(alert).not.toHaveBeenCalled();
});
