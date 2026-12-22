import { expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import { stateConfigAtom } from "@kompose/state/config";
import { getGoogleEventsQueryKey } from "@kompose/state/google-calendar-query-keys";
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
mock.module("expo-router", () => ({
  router: { back, push },
  useNavigationContainerRef: () => ({
    getCurrentOptions: () => ({ presentation: "formSheet" }),
  }),
}));
const { draftFromEvent, newEventDraft, useEventEditor } = await import(
  "@/hooks/use-event-editor"
);
const { useNotifyError } = await import("@/hooks/use-notify-error");
const { draftFromTask, newTaskDraft, useTaskEditor } = await import(
  "@/hooks/use-task-editor"
);
const { failedSaveAtom } = await import("./failed-save");

const day = Temporal.PlainDate.from("2026-11-09");
const calendar = { accountId: "account", calendarId: "calendar" };
const EVENTS_QUERY_KEY = getGoogleEventsQueryKey(calendar, {
  timeMax: "2026-12-01T00:00:00Z",
  timeMin: "2026-11-01T00:00:00Z",
});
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
function NewTask({ onCreate }: { onCreate?: OnCreate }) {
  ({ save } = useTaskEditor({
    ...task,
    editsState: useState<TaskEdits>(task.edits),
    onClose: () => undefined,
    onCreate,
    reading,
    task: null,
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

const savedTask: Task = {
  completedAt: null,
  createdAt: Temporal.Instant.from("2026-11-01T09:00:00Z"),
  description: "Two seats",
  dueDate: null,
  durationMinutes: 30,
  id: "ferry",
  isException: false,
  links: [],
  parentTaskId: null,
  recurrence: null,
  seriesMasterId: null,
  startDate: day,
  startTime: null,
  status: "todo",
  subtaskPosition: 0,
  tags: [],
  title: "Book the ferry",
  updatedAt: Temporal.Instant.from("2026-11-01T09:00:00Z"),
  userId: "user",
};
const taskEdits = { title: "Book the night ferry" };
let notify: ReturnType<typeof useNotifyError>;
function EditTask() {
  notify = useNotifyError();
  ({ save } = useTaskEditor({
    editsState: useState<TaskEdits>(taskEdits),
    initialDraft: draftFromTask(savedTask),
    onClose: () => undefined,
    reading: null,
    task: savedTask,
  }));
  return null;
}

const savedEvent = {
  end: { dateTime: "2026-11-09T10:00:00Z" },
  id: "standup",
  start: { dateTime: "2026-11-09T09:30:00Z" },
  summary: "Standup",
};
const eventEdits = { summary: "Short standup" };
function EditEvent() {
  ({ save } = useEventEditor({
    editsState: useState<EventEdits>(eventEdits),
    initialDraft: draftFromEvent({ ...calendar, event: savedEvent }, "UTC"),
    onClose: () => undefined,
    reading: null,
  }));
  return null;
}

let save: () => void;
/** Saves what an editor holds while every request fails. */
function failToSave(editor: ReactElement) {
  const calls: (string | undefined)[] = [];
  const notifyError = mock<typeof notify>((...failed) => notify(...failed));
  const client = new QueryClient();
  client.setQueryData(TASKS_QUERY_KEY, [savedTask]);
  client.setQueryData(EVENTS_QUERY_KEY, [savedEvent]);
  const store = createStore();
  store.set(timezoneAtom, "UTC");
  store.set(stateConfigAtom, {
    notifyError,
    orpc: createORPCClient<AppRouterClient>({
      call(path) {
        calls.push(path.at(-1));
        return Promise.reject(new Error("fetch failed: offline"));
      },
    }),
  });
  alert.mockReset();
  render(
    <Provider store={store}>
      <QueryClientProvider client={client}>{editor}</QueryClientProvider>
    </Provider>
  );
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
    const { calls, notifyError, store } = failToSave(<Editor />);
    for (const answer of ["Try again", "Keep editing"]) {
      alert.mockImplementationOnce((_title, _message, buttons) =>
        buttons?.find(({ text }) => text === answer)?.onPress?.()
      );
    }
    expect(await opened.promise).toBe("/failed-save");
    expect(calls.filter((name) => name === "create")).toHaveLength(2);
    expect(alert.mock.lastCall?.[1]).toBe(
      "Couldn't reach Kompose. Check your connection and try again."
    );
    expect(store.get(failedSaveAtom)).toEqual(typed);
    // Said once, and not under the sheet that was open.
    expect(notifyError).not.toHaveBeenCalled();
    expect(back).toHaveBeenCalledTimes(1);
  }
);

test.each([
  { Editor: NewTask, kind: "task" },
  { Editor: NewEvent, kind: "event" },
])("a failed add that was undone doesn't ask: $kind", async ({ Editor }) => {
  const settled = Promise.withResolvers();
  failToSave(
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

const movedEvent = {
  ...savedEvent,
  end: { dateTime: "2026-11-09T12:00:00Z" },
  start: { dateTime: "2026-11-09T11:30:00Z" },
};
test.each([
  {
    Editor: EditTask,
    kind: "task",
    newer: { ...savedTask, startDate: day.add({ days: 1 }) },
    queryKey: TASKS_QUERY_KEY,
    // Its page reads the task itself.
    typed: { edits: taskEdits, id: savedTask.id, kind: "task edit" as const },
  },
  {
    Editor: EditEvent,
    kind: "event",
    newer: movedEvent,
    queryKey: EVENTS_QUERY_KEY,
    typed: {
      edits: eventEdits,
      initialDraft: draftFromEvent({ ...calendar, event: movedEvent }, "UTC"),
      kind: "event edit" as const,
    },
  },
])(
  "a failed edit asks, and opens what was changed over the newest $kind",
  async ({ Editor, newer, queryKey, typed }) => {
    const opened = Promise.withResolvers<string>();
    push.mockImplementationOnce(opened.resolve);
    const { calls, client, store } = failToSave(<Editor />);
    const answer = (text: string) =>
      alert.mock.lastCall?.[2]
        ?.find((button) => button.text === text)
        ?.onPress?.();
    const asked = Promise.withResolvers<void>();
    alert.mockImplementation(() => {
      if (alert.mock.calls.length === 1) {
        answer("Try again");
        return;
      }
      asked.resolve();
    });
    await asked.promise;
    // Moved by another save meanwhile, which sending this again would undo.
    client.setQueryData(queryKey, [newer]);
    answer("Try again");
    expect(await opened.promise).toBe("/failed-save");
    expect(calls.filter((name) => name === "update")).toHaveLength(2);
    expect(store.get(failedSaveAtom)).toEqual(typed);
  }
);
