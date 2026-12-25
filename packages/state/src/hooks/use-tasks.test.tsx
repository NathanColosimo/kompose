import { afterAll, afterEach, expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { Temporal } from "temporal-polyfill";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { stateConfigAtom } from "../config";
import { subtasksOf } from "../subtasks";
import { useTaskMutations } from "./use-tasks";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => renderer?.unmount());
});

let mutations: ReturnType<typeof useTaskMutations>;
function Row() {
  mutations = useTaskMutations();
  return null;
}

async function renderRow(call: () => Promise<unknown>) {
  const client = new QueryClient();
  const store = createStore();
  store.set(queryClientAtom, client);
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({ call }),
  });
  await act(() => {
    renderer = create(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <Row />
        </QueryClientProvider>
      </Provider>
    );
  });
  return client;
}

// A row that read a list would be drawn again whenever any task or tag changed.
test("a row that only changes its task reads no list", async () => {
  const client = await renderRow(mock());
  expect(
    client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey)
  ).toEqual([]);
});

test("a new subtask is last while it's saved, also where the clock is behind", async () => {
  const client = await renderRow(() => new Promise(() => undefined));
  const saved: Partial<Task> = {
    createdAt: Temporal.Now.instant().add({ seconds: 2 }),
    parentTaskId: "parent",
    subtaskPosition: 0,
    title: "First",
  };
  client.setQueryData(TASKS_QUERY_KEY, [saved]);
  await act(async () => {
    mutations.createTask.mutate({ parentTaskId: "parent", title: "Second" });
    await Promise.resolve();
  });
  const tasks = client.getQueryData<Task[]>(TASKS_QUERY_KEY) ?? [];
  expect(subtasksOf(tasks, "parent").map(({ title }) => title)).toEqual([
    "First",
    "Second",
  ]);
});
