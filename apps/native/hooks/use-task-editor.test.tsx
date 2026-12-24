import { expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { stateConfigAtom } from "@kompose/state/config";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { useState } from "react";
import type { TaskEdits } from "./use-task-editor";

const alert = mock();
mock.module("react-native", () => ({ Alert: { alert } }));
const { draftFromTask, useTaskEditor } = await import("./use-task-editor");

const saved = { fetchedAt: "", provider: "unknown", url: "https://a.example" };
const task = {
  description: null,
  dueDate: null,
  durationMinutes: 30,
  id: "task",
  links: [saved],
  recurrence: null,
  seriesMasterId: null,
  startDate: null,
  startTime: null,
  status: "todo",
  tags: [],
  title: "Write the announcement",
} as unknown as Task;

let editor: ReturnType<typeof useTaskEditor>;
function Page({ typedLink }: { typedLink: string }) {
  editor = useTaskEditor({
    editsState: useState<TaskEdits>({ typedLink }),
    initialDraft: draftFromTask(task),
    onClose: () => undefined,
    parentTaskId: null,
    reading: null,
    task,
  });
  return null;
}

/** The task's page with that text in "Add a link". */
function open(typedLink: string) {
  const sent = Promise.withResolvers<unknown>();
  const store = createStore();
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call(_path, input) {
        sent.resolve(input);
        return Promise.resolve([]);
      },
    }),
  });
  require("react-dom/server").renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <Page typedLink={typedLink} />
      </QueryClientProvider>
    </Provider>
  );
  return { ...editor, sent: sent.promise };
}

test("a typed address that wasn't confirmed is a change, and is saved", async () => {
  const { hasChanges, save, sent } = open("https://b.example ");
  expect(hasChanges).toBe(true);
  save();
  expect(await sent).toMatchObject({
    task: { links: [saved, { url: "https://b.example" }] },
  });
});

test("an address the task has already is no change", () => {
  expect(open("a.example").hasChanges).toBe(false);
});

test("text that can't be a link asks before it's lost", () => {
  const { hasChanges, save } = open("ferries");
  expect(hasChanges).toBe(true);
  save();
  expect(alert.mock.lastCall?.[0]).toBe("“ferries” isn't a web address");
});
