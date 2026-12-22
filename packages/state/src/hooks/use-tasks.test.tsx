import { afterAll, afterEach, expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { stateConfigAtom } from "../config";
import { useTaskMutations } from "./use-tasks";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => renderer?.unmount());
});

let createTask: ReturnType<typeof useTaskMutations>["createTask"];
function Row() {
  ({ createTask } = useTaskMutations());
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

test.each([{ list: undefined }, { list: [] as Task[] }])(
  "adds that fail together leave the list as it was: %#",
  async ({ list }) => {
    const client = await renderRow(() => Promise.reject(new Error("offline")));
    client.setQueryData(TASKS_QUERY_KEY, list);
    await act(async () => {
      await Promise.allSettled([
        createTask.mutateAsync({ title: "Call mom" }),
        createTask.mutateAsync({ title: "Buy milk" }),
      ]);
    });
    expect(client.getQueryData(TASKS_QUERY_KEY)).toEqual(list);
  }
);
