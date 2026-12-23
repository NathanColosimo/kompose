import { afterAll, afterEach, expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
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

let mutations: ReturnType<typeof useTaskMutations>;
function Row() {
  mutations = useTaskMutations();
  return null;
}

async function mountRow() {
  const client = new QueryClient();
  const store = createStore();
  store.set(queryClientAtom, client);
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({ call: mock() }),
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
  const client = await mountRow();
  expect(
    client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey)
  ).toEqual([]);
});

// Opened without its repeat, a day would be saved without it too, which ends
// the series.
test("the other days have the repeat as soon as a series' first is deleted", async () => {
  const client = await mountRow();
  const recurrence = { freq: "DAILY", interval: 1 };
  client.setQueryData(TASKS_QUERY_KEY, [
    { id: "first", recurrence, seriesMasterId: "first" },
    { id: "second", recurrence: null, seriesMasterId: "first" },
    { id: "single", recurrence: null, seriesMasterId: null },
  ]);
  await act(async () => {
    await mutations.deleteTask.mutateAsync({ id: "first", scope: "this" });
  });
  expect(client.getQueryData<unknown>(TASKS_QUERY_KEY)).toEqual([
    { id: "second", recurrence, seriesMasterId: "first" },
    { id: "single", recurrence: null, seriesMasterId: null },
  ]);
});
