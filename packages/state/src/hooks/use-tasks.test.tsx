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
import { TASKS_QUERY_KEY, tasksQueryOptions } from "../atoms/tasks";
import type { FailedSave, StateConfig } from "../config";
import { stateConfigAtom } from "../config";
import { refreshQueries } from "../refresh-queries";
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
let deleteTask: ReturnType<typeof useTaskMutations>["deleteTask"];
let reorderSubtasks: ReturnType<typeof useTaskMutations>["reorderSubtasks"];
let updateTask: ReturnType<typeof useTaskMutations>["updateTask"];
function Row() {
  ({ createTask, deleteTask, reorderSubtasks, updateTask } =
    useTaskMutations());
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

const rename = (id: string, title: string) =>
  updateTask.mutateAsync({ id, scope: "this", task: { title } });

test.each([
  {
    name: "an edit, with another task edited meanwhile",
    fails: () => rename("milk", "Buy oat milk"),
    meanwhile: () => rename("mom", "Call mom at 5"),
    shows: ["Buy milk", "Pick a shop", "Find a bag", "Call mom at 5"],
  },
  {
    name: "an edit, with the same task ticked meanwhile",
    fails: () => rename("milk", "Buy oat milk"),
    meanwhile: () =>
      updateTask.mutateAsync({
        id: "milk",
        scope: "this",
        task: { status: "done" },
      }),
    shows: ["Buy milk, done", "Pick a shop", "Find a bag", "Call mom"],
  },
  {
    name: "an edit, with the same words changed again meanwhile",
    fails: () => rename("milk", "Buy oat milk"),
    meanwhile: () => rename("milk", "Buy soy milk"),
    shows: ["Buy soy milk", "Pick a shop", "Find a bag", "Call mom"],
  },
  {
    name: "an edit, with another task deleted meanwhile",
    fails: () => rename("milk", "Buy oat milk"),
    meanwhile: () => deleteTask.mutateAsync({ id: "mom", scope: "this" }),
    shows: ["Buy milk", "Pick a shop", "Find a bag"],
  },
  {
    name: "a parent finished with its subtasks, one renamed meanwhile",
    fails: () =>
      updateTask.mutateAsync({
        completeOpenSubtasks: true,
        id: "milk",
        scope: "this",
        task: { status: "done" },
      }),
    meanwhile: () => rename("shop", "Pick a market"),
    shows: ["Buy milk", "Pick a market", "Find a bag", "Call mom"],
  },
  {
    name: "a delete, with another task edited meanwhile",
    fails: () => deleteTask.mutateAsync({ id: "milk", scope: "this" }),
    meanwhile: () => rename("mom", "Call mom at 5"),
    shows: ["Buy milk", "Pick a shop", "Find a bag", "Call mom at 5"],
  },
  {
    name: "a new order, with one of the subtasks renamed meanwhile",
    fails: () =>
      reorderSubtasks.mutateAsync({
        parentTaskId: "milk",
        subtaskIds: ["bag", "shop"],
      }),
    meanwhile: () => rename("shop", "Pick a market"),
    shows: ["Buy milk", "Pick a market", "Find a bag", "Call mom"],
  },
])("a write that fails undoes only itself: $name", async (writes) => {
  const answer = Promise.withResolvers<unknown>();
  const call = mock((): Promise<unknown> => new Promise(() => undefined));
  call.mockImplementationOnce(() => answer.promise);
  const client = await renderRow(call);
  const task = (id: string, title: string, parentTaskId: string | null) =>
    ({ id, parentTaskId, status: "todo", subtaskPosition: 0, title }) as Task;
  client.setQueryData(TASKS_QUERY_KEY, [
    task("milk", "Buy milk", null),
    task("shop", "Pick a shop", "milk"),
    task("bag", "Find a bag", "milk"),
    task("mom", "Call mom", null),
  ]);

  await act(() => {
    writes.fails().catch(() => undefined);
  });
  await act(() => {
    writes.meanwhile();
  });
  await act(() => answer.reject(new Error("offline")));
  expect(
    client
      .getQueryData<Task[]>(TASKS_QUERY_KEY)
      ?.map(({ status, subtaskPosition, title }) =>
        [title, status === "done" && "done", subtaskPosition && "moved"]
          .filter(Boolean)
          .join(", ")
      )
  ).toEqual([...writes.shows]);
});

test("a reload during a write doesn't undo it, and the last write reads again", async () => {
  const ticked = Promise.withResolvers<unknown>();
  const deleted = Promise.withResolvers<unknown>();
  const reads: PromiseWithResolvers<unknown>[] = [];
  const call = ([, name]: readonly string[]): Promise<unknown> => {
    if (name === "list") {
      reads.push(Promise.withResolvers());
      return reads.at(-1)?.promise as Promise<unknown>;
    }
    return name === "delete" ? deleted.promise : ticked.promise;
  };
  const answer = (...tasks: string[]) =>
    act(() =>
      reads.at(-1)?.resolve(
        tasks.map((task) => {
          const [id, status] = task.split(" ");
          return { id, status };
        })
      )
    );
  const client = await renderRow(call);
  const list = new QueryObserver(
    client,
    tasksQueryOptions(createORPCClient<AppRouterClient>({ call }))
  );
  list.subscribe(() => undefined);
  const shown = () =>
    list.getCurrentResult().data?.map(({ id, status }) => `${id} ${status}`);
  await answer("milk todo", "mom todo");
  expect(shown()).toEqual(["milk todo", "mom todo"]);

  await act(() => {
    updateTask.mutate({ id: "milk", scope: "this", task: { status: "done" } });
    deleteTask.mutate({ id: "mom", scope: "this" });
  });
  // As live updates do when the first of two saves is announced.
  await act(() => {
    refreshQueries(client, TASKS_QUERY_KEY, "all");
  });
  await answer("milk todo", "mom todo");
  expect(shown()).toEqual(["milk done"]);

  await act(() => ticked.resolve([]));
  expect(reads).toHaveLength(2);
  await act(() => deleted.resolve(undefined));
  expect(reads).toHaveLength(3);
  await answer("milk done", "dad todo");
  expect(shown()).toEqual(["milk done", "dad todo"]);
});

// "Make subtask" does both: it adds the subtask and takes the item off its
// parent's checklist.
test("an edit that fails after an add did leaves the add out", async () => {
  const client = await renderRow(() => Promise.reject(new Error("offline")));
  const parent = { description: "- [ ] Call mom", id: "trip", tags: [] };
  client.setQueryData<unknown[]>(TASKS_QUERY_KEY, [parent]);
  await act(async () => {
    await Promise.allSettled([
      createTask.mutateAsync({ parentTaskId: "trip", title: "Call mom" }),
      updateTask.mutateAsync({
        id: "trip",
        scope: "this",
        task: { description: "" },
      }),
    ]);
  });
  expect(client.getQueryData<unknown[]>(TASKS_QUERY_KEY)).toMatchObject([
    parent,
  ]);
});
