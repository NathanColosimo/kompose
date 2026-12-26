import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { createORPCClient } from "@orpc/client";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import type { FailedSave, StateConfig } from "../config";
import { stateConfigAtom } from "../config";
import { UNSAVED_CHANGES } from "../unsaved-changes";
import { useTaskMutations } from "./use-tasks";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => renderer?.unmount());
  onlineManager.setOnline(true);
});

let createTask: ReturnType<typeof useTaskMutations>["createTask"];
let parseLink: ReturnType<typeof useTaskMutations>["parseLink"];
let updateTask: ReturnType<typeof useTaskMutations>["updateTask"];
function Row() {
  ({ createTask, parseLink, updateTask } = useTaskMutations());
  return null;
}

async function renderRow(
  call: (path: readonly string[], input: unknown) => Promise<unknown>,
  notifyError?: StateConfig["notifyError"]
) {
  const client = new QueryClient();
  const store = createStore();
  store.set(queryClientAtom, client);
  store.set(stateConfigAtom, {
    notifyError,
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

test("offline, a new task is unsaved and a link that waits to be looked up isn't", async () => {
  const client = await renderRow(() => Promise.resolve([]));
  onlineManager.setOnline(false);
  await act(() => {
    createTask.mutate({ title: "Call mom" });
    parseLink.mutate("https://example.com");
  });
  expect(client.isMutating(UNSAVED_CHANGES)).toBe(1);

  await act(() => onlineManager.setOnline(true));
  expect(client.isMutating(UNSAVED_CHANGES)).toBe(0);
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

const WORDS = { description: "Oil is in the garage", title: "Fix the door" };
const SAVE = { id: "door", scope: "this", task: WORDS } as const;

test.each([
  {
    send: () => updateTask.mutateAsync(SAVE),
    sent: SAVE,
    title: "Couldn't save “Fix the door”",
  },
  {
    send: () => createTask.mutateAsync(WORDS),
    sent: WORDS,
    title: "Couldn't add “Fix the door”",
  },
  {
    send: () =>
      createTask.mutateAsync({
        ...WORDS,
        failureMessage: "Couldn't add “Fix the door friday”",
      }),
    sent: WORDS,
    title: "Couldn't add “Fix the door friday”",
  },
])(
  "a failure keeps the words and can be sent again: $title",
  async ({ send, sent, title }) => {
    const again = Promise.withResolvers<unknown>();
    const call = mock(
      (_path: readonly string[], _input: unknown): Promise<unknown> =>
        Promise.reject(new Error("offline"))
    );
    const notifyError = mock(
      (_error: Error, _failed?: FailedSave) => undefined
    );
    const client = await renderRow(call, notifyError);
    client.setQueryData<Task[]>(TASKS_QUERY_KEY, []);
    await act(async () => {
      await send().catch(() => undefined);
    });
    const failed = notifyError.mock.lastCall?.[1];
    expect(failed).toMatchObject({ notes: WORDS.description, title });

    // Its editor has closed by the time anyone presses Try again.
    await act(() => renderer?.unmount());
    call.mockImplementation((_path, input) => {
      again.resolve(input);
      return Promise.resolve([]);
    });
    failed?.tryAgain();
    expect(await again.promise).toEqual(sent);
  }
);

test("an add with no message says nothing: its caller does", async () => {
  const notifyError = mock();
  await renderRow(() => Promise.reject(new Error("offline")), notifyError);
  await act(async () => {
    await createTask
      .mutateAsync({ ...WORDS, failureMessage: null })
      .catch(() => undefined);
  });
  expect(notifyError).not.toHaveBeenCalled();
});

test.each(["this", "following"] as const)(
  "a failed edit of %s knows when what it would write has changed since",
  async (scope) => {
    const notifyError = mock(
      (_error: Error, _failed?: FailedSave) => undefined
    );
    const client = await renderRow(
      () => Promise.reject(new Error("offline")),
      notifyError
    );
    // A new copy each time, as every reload of the list is.
    const door = (changes: Partial<Task> = {}) =>
      [
        { ...WORDS, id: "door", tags: [{ id: "home" }], ...changes },
      ] as unknown as Task[];
    client.setQueryData(TASKS_QUERY_KEY, door());
    await act(async () => {
      await updateTask.mutateAsync({ ...SAVE, scope }).catch(() => undefined);
    });
    const hasChanged = notifyError.mock.lastCall?.[1]?.hasChanged;
    expect(hasChanged?.(door({ status: "done" }))).toBe(false);
    expect(hasChanged?.(door({ description: "It's at Sam's" }))).toBe(true);
    expect(hasChanged?.(door({ tags: [] }))).toBe(true);
    expect(hasChanged?.([])).toBe(true);
  }
);

test("a tick that fails has no words to keep", async () => {
  const offline = new Error("offline");
  const notifyError = mock();
  await renderRow(() => Promise.reject(offline), notifyError);
  await act(async () => {
    await updateTask
      .mutateAsync({ id: "door", scope: "this", task: { status: "done" } })
      .catch(() => undefined);
  });
  expect(notifyError.mock.calls).toEqual([[offline, undefined]]);
});
