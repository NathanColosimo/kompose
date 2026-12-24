import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { createORPCClient } from "@orpc/client";
import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from "@tanstack/react-query";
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

test("adds that fail together leave the list as it was", async () => {
  const client = await renderRow(() => Promise.reject(new Error("offline")));
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, []);
  await act(async () => {
    await Promise.allSettled([
      createTask.mutateAsync({ title: "Call mom" }),
      createTask.mutateAsync({ title: "Buy milk" }),
    ]);
  });
  expect(client.getQueryData<Task[]>(TASKS_QUERY_KEY)).toEqual([]);
});

describe("an add during the first load", () => {
  async function addWhileLoading() {
    const saved = Promise.withResolvers();
    const client = await renderRow(() => saved.promise);
    const loaded = Promise.withResolvers<Task[]>();
    const read = mock(() => loaded.promise);
    new QueryObserver(client, {
      queryFn: read,
      queryKey: TASKS_QUERY_KEY,
    }).subscribe(() => undefined);
    await act(async () => {
      createTask.mutate({ title: "Call mom" });
      await Promise.resolve();
    });
    return { client, loaded, read, saved };
  }

  test("shows with the list, not before it", async () => {
    const { client, loaded, read } = await addWhileLoading();
    expect(client.getQueryData(TASKS_QUERY_KEY)).toBeUndefined();

    await act(() => loaded.resolve([]));
    expect(client.getQueryData<Task[]>(TASKS_QUERY_KEY)).toMatchObject([
      { title: "Call mom" },
    ]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  test("reads the list again if saved first, as that load may miss it", async () => {
    const { client, loaded, read, saved } = await addWhileLoading();
    await act(() => saved.resolve([]));
    expect(read).toHaveBeenCalledTimes(2);

    await act(() => loaded.resolve([]));
    expect(client.getQueryData<Task[]>(TASKS_QUERY_KEY)).toEqual([]);
  });
});
