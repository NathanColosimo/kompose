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
import { refreshQueries } from "../refresh-queries";
import { useTaskChecklist } from "./use-task-checklist";
import { taskQuestionAtom, useTasksQuery } from "./use-tasks";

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
  const { data } = useTasksQuery();
  const task = data?.find(({ id }) => id === "trip") ?? null;
  const [description, setDescription] = useState(task?.description ?? "");
  shown = description;
  checklist = useTaskChecklist({
    changeDescription: setDescription,
    description,
    onSubtaskFailed,
    task,
  });
  return null;
}

/** A form over `trip`, the lists saved from it, and its creates to answer. */
async function openForm(description = LIST) {
  const creates: PromiseWithResolvers<Task[]>[] = [];
  const saves: string[] = [];
  const server = {
    isReadStuck: false,
    trip: { ...trip, description },
  };
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, [server.trip]);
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
          const { task } = input as { task: { description: string } };
          saves.push(task.description);
          server.trip = { ...server.trip, ...task };
        }
        if (server.isReadStuck) {
          return new Promise(() => undefined);
        }
        return Promise.resolve(method === "get" ? server.trip : [server.trip]);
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
  return { client, creates, saves, server, store };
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

test("another device's notes survive two items leaving the list", async () => {
  const { client, creates, saves, server } = await openForm();
  await make("Pack");
  await settle(() => {
    server.trip = { ...server.trip, description: `${LIST}\nFrom Sam` };
    refreshQueries(client, TASKS_QUERY_KEY);
  });
  await make("Call Ana");
  await settle(() => creates[0]?.resolve([]));
  await settle(() => creates[1]?.resolve([]));
  expect(saves.at(-1)).toBe("- [ ] Book the ferry\n\nFrom Ana\nFrom Sam");
});

test("a question answered once the subtask is in saves the list without the item", async () => {
  const { creates, store } = await openForm();
  await make("Pack");
  store.set(taskQuestionAtom, {
    flag: "completeOpenSubtasks",
    message: "",
    title: "",
    update: {
      id: "trip",
      scope: "this",
      task: { description: checklist.withMovingItems(shown), status: "done" },
    },
  });
  await settle(() => creates[0]?.resolve([]));
  expect(store.get(taskQuestionAtom)?.update.task).toEqual({
    description: "- [ ] Book the ferry\n- [ ] Call Ana\n\nFrom Ana",
    status: "done",
  });
});

test("an item is saved with the form only until its subtask is in", async () => {
  const { creates, saves, server } = await openForm();
  await make("Pack");
  expect(checklist.withMovingItems(shown)).toBe(LIST);
  server.isReadStuck = true;
  await settle(() => creates[0]?.resolve([]));
  expect(checklist.withMovingItems(shown)).toBe(shown);
  expect(saves).toEqual([]);
});

test("two items whose subtasks are in at the same moment both leave the list", async () => {
  const { creates, saves } = await openForm();
  await make("Pack");
  await make("Call Ana");
  await settle(() => {
    creates[0]?.resolve([]);
    creates[1]?.resolve([]);
  });
  await settle(() => undefined);
  expect(saves.at(-1)).toBe("- [ ] Book the ferry\n\nFrom Ana");
});

test("a tick made just as a failed item comes back leaves it there", async () => {
  const { creates } = await openForm();
  await make("Pack");
  // As a press finds it that lands before the next drawing.
  const { arrangeChecklist } = checklist;
  const ticked = shown.replace("[ ] Book", "[x] Book");
  await settle(() => creates[0]?.reject(new Error("fetch failed: offline")));
  await act(() => arrangeChecklist(ticked));
  expect(shown).toBe(LIST.replace("[ ] Book", "[x] Book"));
});

test("on an agent's list, a tick is saved while another item is on its way", async () => {
  const { saves } = await openForm(
    "* [ ] Book the ferry\n* [ ] Pack\nFrom Ana"
  );
  await make("Pack");
  await settle(() => checklist.arrangeChecklist("- [x] Book the ferry"));
  expect(saves).toEqual(["- [x] Book the ferry\n- [ ] Pack"]);
});

test("of two items with the same text, the one made a subtask leaves", async () => {
  const { creates, saves } = await openForm(
    "- [x] Pack\n- [ ] Eat\n- [ ] Pack"
  );
  await act(() => {
    checklist.makeSubtask(
      { done: false, text: "Pack" },
      "- [x] Pack\n- [ ] Eat"
    );
  });
  await settle(() => creates[0]?.resolve([]));
  expect(saves).toEqual(["- [x] Pack\n- [ ] Eat"]);
});
