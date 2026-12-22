import { afterAll, afterEach, expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { useState } from "react";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { Temporal } from "temporal-polyfill";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { stateConfigAtom } from "../config";
import { useTaskChecklist } from "./use-task-checklist";
import { useTasksQuery } from "./use-tasks";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => renderer?.unmount());
});

const LIST = "- [ ] Book the ferry\n- [ ] Pack\n- [ ] Call Ana\n\nFrom Ana";
const now = Temporal.Now.instant();
const trip: Task = {
  completedAt: null,
  createdAt: now,
  description: LIST,
  dueDate: null,
  durationMinutes: 30,
  id: "trip",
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
  title: "Trip",
  updatedAt: now,
  userId: "user",
};

const onSubtaskFailed = mock();
let checklist: ReturnType<typeof useTaskChecklist>;
let shown: string;
function Form() {
  const [description, setDescription] = useState(LIST);
  shown = description;
  checklist = useTaskChecklist({
    changeDescription: setDescription,
    description,
    onSubtaskFailed,
    task: useTasksQuery().data?.find(({ id }) => id === "trip") ?? null,
  });
  return null;
}

/** A form over `trip`, the lists saved from it, and its creates to answer. */
async function openForm() {
  const creates: PromiseWithResolvers<Task[]>[] = [];
  const saves: string[] = [];
  let server = trip;
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, [trip]);
  const store = createStore();
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call(path, input) {
        const method = path.at(-1);
        if (method === "create") {
          const created = Promise.withResolvers<Task[]>();
          creates.push(created);
          return created.promise;
        }
        if (method === "update") {
          const { description } = (input as { task: Pick<Task, "description"> })
            .task;
          saves.push(description ?? "");
          server = { ...server, description };
        }
        return Promise.resolve([server]);
      },
    }),
  });
  await act(() => {
    renderer = create(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <Form />
        </QueryClientProvider>
      </Provider>
    );
  });
  return { creates, saves };
}

const without = (text: string) =>
  shown
    .split("\n")
    .filter((line) => !line.endsWith(text))
    .join("\n");
const make = (text: string) =>
  act(() => {
    checklist.makeSubtask({ done: false, text }, without(text));
  });
const settle = (answer: () => void) =>
  act(async () => {
    answer();
    await new Promise((resolve) => setTimeout(resolve, 1));
  });

test("an item whose subtask fails after another is ticked goes back, and stays saved", async () => {
  const { creates, saves } = await openForm();
  await make("Book the ferry");
  await settle(() =>
    checklist.arrangeChecklist(shown.replace("[ ] Pack", "[x] Pack"))
  );
  await settle(() => creates[0]?.reject(new Error("fetch failed: offline")));
  expect(onSubtaskFailed.mock.lastCall?.[0]).toBe(
    "Couldn't make “Book the ferry” a subtask"
  );
  expect(shown).toBe(LIST.replace("[ ] Pack", "[x] Pack"));
  expect(saves).toEqual([shown]);
});

test("two items whose subtasks both fail go back in order", async () => {
  const { creates, saves } = await openForm();
  await make("Book the ferry");
  await make("Pack");
  expect(shown).toBe("- [ ] Call Ana\n\nFrom Ana");
  await settle(() => creates[0]?.reject(new Error("fetch failed: offline")));
  await settle(() => creates[1]?.reject(new Error("fetch failed: offline")));
  expect(shown).toBe(LIST);
  expect(saves).toEqual([]);
});
