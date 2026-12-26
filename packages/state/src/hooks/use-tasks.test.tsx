import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type {
  CreateTaskInput,
  Task,
  TaskChanges,
} from "@kompose/api/routers/task/contract";
import { dayId } from "@kompose/api/routers/task/series";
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
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import { TASKS_QUERY_KEY, tasksQueryOptions } from "../atoms/tasks";
import type { FailedSave, StateConfig } from "../config";
import { stateConfigAtom } from "../config";
import { refreshQueries } from "../refresh-queries";
import type { TaskUpdateVariables } from "../subtasks";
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
let updateTaskOrAsk: ReturnType<typeof useTaskMutations>["updateTaskOrAsk"];
function Row() {
  ({ createTask, deleteTask, reorderSubtasks, updateTask, updateTaskOrAsk } =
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

/** The list as the apps read it, with each answer held in `reads`. */
async function renderList(save: (path: readonly string[]) => Promise<unknown>) {
  const reads: PromiseWithResolvers<unknown>[] = [];
  const call = (path: readonly string[]) => {
    if (path[1] !== "list") {
      return save(path);
    }
    const read = Promise.withResolvers<unknown>();
    reads.push(read);
    return read.promise;
  };
  const client = await renderRow(call);
  const list = new QueryObserver(
    client,
    tasksQueryOptions(createORPCClient<AppRouterClient>({ call }))
  );
  list.subscribe(() => undefined);
  return {
    client,
    reads,
    /** "milk done | mom", or undefined while the list first loads. */
    shown: () => list.getCurrentResult().data?.map(describeTask).join(" | "),
  };
}

const describeTask = ({ status, subtaskPosition, title }: Task) =>
  [title, status === "done" && "done", subtaskPosition]
    .filter(Boolean)
    .join(" ");

const makeTask = (title: string, more: Partial<Task> = {}) =>
  ({
    id: title,
    parentTaskId: null,
    seriesMasterId: null,
    status: "todo",
    subtaskPosition: 0,
    title,
    ...more,
  }) as Task;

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
      createTask.mutateAsync({ id: "mom", title: "Call mom" }),
      createTask.mutateAsync({ id: "milk", title: "Buy milk" }),
    ]);
  });
  expect(client.getQueryData<Task[]>(TASKS_QUERY_KEY)).toEqual([]);
});

describe("an add during the first load", () => {
  async function addWhileLoading(...titles: string[]) {
    const saves: PromiseWithResolvers<unknown>[] = [];
    const list = await renderList(() => {
      const save = Promise.withResolvers<unknown>();
      saves.push(save);
      return save.promise;
    });
    await act(() => {
      for (const title of titles) {
        createTask.mutate({ id: title, title });
      }
    });
    return { ...list, saves };
  }

  test("shows with the list, not before it", async () => {
    const { reads, shown } = await addWhileLoading("mom");
    expect(shown()).toBeUndefined();

    await act(() => reads[0]?.resolve([makeTask("milk")]));
    expect(shown()).toBe("mom | milk");
    expect(reads).toHaveLength(1);
  });

  test("reads the list again if saved first, as that load may miss it", async () => {
    const { reads, saves, shown } = await addWhileLoading("mom");
    await act(() => saves[0]?.resolve([makeTask("mom")]));
    expect(reads).toHaveLength(2);

    await act(() => reads[1]?.resolve([makeTask("mom")]));
    expect(shown()).toBe("mom");
  });

  test("shows once when that load has it, beside one still being saved", async () => {
    const { reads, saves, shown } = await addWhileLoading("mom", "dad");
    await act(() => saves[0]?.resolve([makeTask("mom")]));
    await act(() => reads[0]?.resolve([makeTask("mom")]));
    expect(shown()).toBe("dad | mom");
  });

  test("doesn't show when it failed, beside one still being saved", async () => {
    const { reads, saves, shown } = await addWhileLoading("mom", "dad");
    await act(() => saves[0]?.reject(new Error("offline")));
    await act(() => reads[0]?.resolve([]));
    expect(shown()).toBe("dad");
  });
});

const WORDS = { description: "Oil is in the garage", title: "Fix the door" };
const ADD = { ...WORDS, id: "door" };
const SAVE = {
  id: "door",
  scope: "this" as const,
  // As the web editor sends it: with the tags, changed or not.
  task: { ...WORDS, tagIds: ["home"] },
};

test.each([
  {
    send: () => updateTask.mutateAsync(SAVE),
    sent: SAVE,
    title: "Couldn't save “Fix the door”",
  },
  {
    send: () => createTask.mutateAsync(ADD),
    sent: ADD,
    title: "Couldn't add “Fix the door”",
  },
  {
    send: () =>
      createTask.mutateAsync({
        ...ADD,
        failureMessage: "Couldn't add “Fix the door friday”",
      }),
    sent: ADD,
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

test("an add whose caller says it doesn't show the app's notice", async () => {
  const notifyError = mock();
  const onFail = mock();
  await renderRow(() => Promise.reject(new Error("offline")), notifyError);
  await act(async () => {
    await createTask.mutateAsync({ ...ADD, onFail }).catch(() => undefined);
  });
  expect(onFail).toHaveBeenCalledTimes(1);
  expect(notifyError).not.toHaveBeenCalled();
});

test.each(["this", "following"] as const)(
  "a failed edit of %s knows when what it would write has changed since",
  async (scope) => {
    const notifyError = mock(
      (_error: Error, _failed?: FailedSave) => undefined
    );
    const client = await renderRow(
      mock()
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(new Error("offline")),
      notifyError
    );
    client.setQueryData(TAGS_QUERY_KEY, [{ id: "home" }]);
    // A new copy each time, as every reload of the list is.
    const door = (changes: Partial<Task> = {}) =>
      [
        { ...WORDS, id: "door", tags: [{ id: "home" }], ...changes },
      ] as unknown as Task[];
    client.setQueryData(TASKS_QUERY_KEY, door());
    await act(async () => {
      // One that's saved, and the list not read again yet.
      await updateTask.mutateAsync(SAVE);
      await updateTask.mutateAsync({ ...SAVE, scope }).catch(() => undefined);
    });
    const hasChanged = notifyError.mock.lastCall?.[1]?.hasChanged;
    expect(hasChanged?.(client.getQueryData(TASKS_QUERY_KEY) ?? [])).toBe(
      false
    );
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

const edit = (id: string, task: TaskUpdateVariables["task"]) =>
  updateTask.mutateAsync({ id, scope: "this", task });
const rename = (id: string, title: string) => edit(id, { title });
const order = (...subtaskIds: string[]) =>
  reorderSubtasks.mutateAsync({ parentTaskId: "milk", subtaskIds });

test.each([
  {
    name: "an edit, with the same task ticked meanwhile",
    fails: () => rename("milk", "oat milk"),
    meanwhile: () => [edit("milk", { status: "done" })],
    shows: "milk done | shop | bag | cash | mom",
  },
  {
    name: "an edit, with the same words changed again meanwhile",
    fails: () => rename("milk", "oat milk"),
    meanwhile: () => [rename("milk", "soy milk")],
    shows: "soy milk | shop | bag | cash | mom",
  },
  {
    name: "a tick, with the task unticked and ticked again meanwhile",
    fails: () => edit("milk", { status: "done" }),
    meanwhile: () => [
      edit("milk", { status: "todo" }),
      edit("milk", { status: "done" }),
    ],
    shows: "milk done | shop | bag | cash | mom",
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
    meanwhile: () => [rename("shop", "market")],
    shows: "milk | market | bag | cash | mom",
  },
  {
    name: "a delete, with another task edited meanwhile",
    fails: () => deleteTask.mutateAsync({ id: "milk", scope: "this" }),
    meanwhile: () => [rename("mom", "mom at 5")],
    shows: "milk | shop | bag | cash | mom at 5",
  },
  {
    name: "a subtask's delete, with its parent deleted meanwhile",
    fails: () => deleteTask.mutateAsync({ id: "shop", scope: "this" }),
    meanwhile: () => [deleteTask.mutateAsync({ id: "milk", scope: "this" })],
    shows: "mom",
  },
  {
    name: "a new order, with another made meanwhile",
    fails: () => order("bag", "shop", "cash"),
    meanwhile: () => [order("bag", "cash", "shop")],
    shows: "milk | shop -1 | bag -3 | cash -2 | mom",
  },
])("a write that fails undoes only itself: $name", async (writes) => {
  const answer = Promise.withResolvers<unknown>();
  const call = mock((): Promise<unknown> => new Promise(() => undefined));
  call.mockImplementationOnce(() => answer.promise);
  const client = await renderRow(call);
  client.setQueryData(TASKS_QUERY_KEY, [
    makeTask("milk"),
    makeTask("shop", { parentTaskId: "milk" }),
    makeTask("bag", { parentTaskId: "milk" }),
    makeTask("cash", { parentTaskId: "milk" }),
    makeTask("mom"),
  ]);

  await act(() => {
    writes.fails().catch(() => undefined);
  });
  await act(() => {
    writes.meanwhile();
  });
  await act(() => answer.reject(new Error("offline")));
  expect(
    client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.map(describeTask).join(" | ")
  ).toBe(writes.shows);
});

test("a tick that fails during an earlier add leaves the new task there once", async () => {
  const ticked = Promise.withResolvers<unknown>();
  const { reads, shown } = await renderList(([, name]) =>
    name === "update" ? ticked.promise : new Promise(() => undefined)
  );
  await act(() => reads[0]?.resolve([makeTask("mom")]));
  await act(() => {
    createTask.mutate({ id: "milk", title: "milk" });
    edit("mom", { status: "done" }).catch(() => undefined);
  });
  await act(() => ticked.reject(new Error("offline")));
  expect(shown()).toBe("milk | mom");
});

test("two edits of a task that both fail leave it as it was, and can both be sent again", async () => {
  const notifyError = mock((_error: Error, _failed?: FailedSave) => undefined);
  const client = await renderRow(
    () => Promise.reject(new Error("offline")),
    notifyError
  );
  client.setQueryData(TASKS_QUERY_KEY, [makeTask("milk")]);
  await act(async () => {
    await Promise.allSettled([
      rename("milk", "oat milk"),
      rename("milk", "soy milk"),
    ]);
  });
  const tasks = client.getQueryData<Task[]>(TASKS_QUERY_KEY) ?? [];
  expect(tasks).toEqual([makeTask("milk")]);
  expect(
    notifyError.mock.calls.map(([, failed]) => failed?.hasChanged?.(tasks))
  ).toEqual([false, false]);
});

test("a repeating task shows each of its days at once, and goes once deleted, during another save", async () => {
  const made = Promise.withResolvers<unknown>();
  const { reads, shown } = await renderList(([, name]) =>
    name === "create" ? made.promise : new Promise(() => undefined)
  );
  await act(() => reads[0]?.resolve([makeTask("milk")]));
  await act(() => {
    edit("milk", { status: "done" });
    createTask.mutate({
      id: "water 22",
      recurrence: { count: 3, freq: "DAILY", interval: 1 },
      startDate: Temporal.PlainDate.from("2026-12-22"),
      title: "water",
    });
  });
  expect(shown()).toBe("water | water | water | milk done");
  const days = ["22", "23", "24"].map((day) =>
    makeTask(`water ${day}`, {
      seriesMasterId: "water 22",
      startDate: Temporal.PlainDate.from(`2026-12-${day}`),
    })
  );
  const someDay = makeTask("water some day", { seriesMasterId: "water 22" });
  await act(() => made.resolve([...days, someDay]));
  expect(shown()).toBe(
    "water 22 | water 23 | water 24 | water some day | milk done"
  );

  await act(() => {
    deleteTask.mutate({ id: "water 23", scope: "following" });
  });
  expect(shown()).toBe("water 22 | water some day | milk done");
});

test.each<{
  changes: TaskChanges;
  shows: string;
  title?: string;
  what: string;
}>([
  {
    changes: { tagIds: ["home"], title: "ferns" },
    shows: "water 22 | ferns #Home | ferns #Home | milk",
    what: "its words and tags on every later day",
  },
  {
    changes: { recurrence: null },
    shows: "water 22 | water 23 | milk",
    what: "the one task that a cleared repeat leaves",
  },
  {
    changes: {
      recurrence: { count: 3, freq: "WEEKLY", byDay: ["WE"], interval: 1 },
      title: "ferns",
    },
    shows: "ferns | ferns | water 22 | ferns | milk",
    what: "the days of a changed repeat",
  },
  {
    changes: {
      recurrence: { count: 2, freq: "DAILY", interval: 1 },
      startDate: Temporal.PlainDate.from("2026-12-22"),
      tagIds: ["home"],
    },
    shows: "milk #Home | water 22 | water 23 | water 24 | milk #Home",
    title: "milk",
    what: "the days of a first repeat",
  },
])(
  "an edit shows $what at once, until it's refused",
  async ({ changes, shows, title: id = "water 23" }) => {
    const saved = Promise.withResolvers<unknown>();
    const { client, reads } = await renderList(() => saved.promise);
    client.setQueryData(TAGS_QUERY_KEY, [{ id: "home", name: "Home" }]);
    const days = ["22", "23", "24"].map((day) =>
      makeTask(`water ${day}`, {
        recurrence: day === "22" ? { freq: "DAILY", interval: 1 } : null,
        seriesMasterId: "water 22",
        startDate: Temporal.PlainDate.from(`2026-12-${day}`),
        tags: [],
      })
    );
    await act(() =>
      reads[0]?.resolve([...days, makeTask("milk", { tags: [] })])
    );
    const shown = () =>
      client
        .getQueryData<Task[]>(TASKS_QUERY_KEY)
        ?.map(({ tags, title }) =>
          [title, ...tags.map(({ name }) => `#${name}`)].join(" ")
        )
        .join(" | ");

    await act(() => {
      updateTaskOrAsk({ id, scope: "following", task: changes });
    });
    expect(shown()).toBe(shows);
    await act(() => saved.reject(new Error("offline")));
    expect(shown()).toBe("water 22 | water 23 | water 24 | milk");
  }
);

test.each<{ changes: TaskChanges; shows: string; what: string }>([
  {
    changes: { title: "ferns" },
    shows: "water 22 | water 23 | ferns | milk",
    what: "stays",
  },
  {
    // The server doesn't count new tags as an edit of the day.
    changes: { tagIds: [] },
    shows: "water 22 | water 23 | milk",
    what: "goes with only new tags",
  },
])(
  "a day being saved on its own $what when the repeat ends before it, and goes if its save fails",
  async ({ changes, shows }) => {
    const saved = Promise.withResolvers<unknown>();
    const answers = [saved.promise];
    const { reads, shown } = await renderList(
      () => answers.shift() ?? new Promise(() => undefined)
    );
    const days = ["22", "23", "24"].map((day) =>
      makeTask(`water ${day}`, {
        isException: false,
        recurrence: day === "22" ? { freq: "DAILY", interval: 1 } : null,
        seriesMasterId: "water 22",
        startDate: Temporal.PlainDate.from(`2026-12-${day}`),
      })
    );
    await act(() => reads[0]?.resolve([...days, makeTask("milk")]));
    await act(() => {
      updateTask.mutate({ id: "water 24", scope: "this", task: changes });
      updateTask.mutate({
        id: "water 23",
        scope: "following",
        task: { recurrence: null },
      });
    });
    expect(shown()).toBe(shows);
    await act(() => saved.reject(new Error("offline")));
    expect(shown()).toBe("water 22 | water 23 | milk");
  }
);

test("a reload during a write doesn't undo it, and the last write reads again", async () => {
  const ticked = Promise.withResolvers<unknown>();
  const deleted = Promise.withResolvers<unknown>();
  const { client, reads, shown } = await renderList(([, name]) =>
    name === "delete" ? deleted.promise : ticked.promise
  );
  const old = [makeTask("milk"), makeTask("mom")];
  await act(() => reads[0]?.resolve(old));
  await act(() => {
    edit("milk", { status: "done" });
    deleteTask.mutate({ id: "mom", scope: "this" });
  });
  // As live updates do when the first of two saves is announced.
  await act(() => {
    refreshQueries(client, TASKS_QUERY_KEY, "all");
  });
  await act(() => reads[1]?.resolve(old));
  expect(shown()).toBe("milk done");

  await act(() => ticked.resolve([]));
  expect(reads).toHaveLength(2);
  await act(() => deleted.resolve(undefined));
  expect(reads).toHaveLength(3);
  await act(() =>
    reads[2]?.resolve([makeTask("milk", { status: "done" }), makeTask("dad")])
  );
  expect(shown()).toBe("milk done | dad");
});

test("an add sent again leaves the task the first one made as it is now", async () => {
  const client = await renderRow(() => Promise.reject(new Error("offline")));
  const made = [makeTask("mom", { status: "done" })];
  client.setQueryData(TASKS_QUERY_KEY, made);
  const sent = createTask.mutateAsync({ id: "mom", title: "mom" });
  expect(client.getQueryData<Task[]>(TASKS_QUERY_KEY)).toEqual(made);
  await act(() => expect(sent).rejects.toThrow("offline"));
  expect(client.getQueryData<Task[]>(TASKS_QUERY_KEY)).toEqual(made);
});

test.each([
  {
    name: "a tick",
    change: () => edit("mom", { status: "done" }),
    sends: "update",
    shows: "mom done | milk",
  },
  {
    name: "a delete",
    change: () => deleteTask.mutateAsync({ id: "mom", scope: "this" }),
    sends: "delete",
    shows: "milk",
  },
  {
    name: "a subtask of it",
    change: () =>
      createTask.mutateAsync({
        id: "number",
        parentTaskId: "mom",
        title: "number",
      }),
    sends: "create",
    shows: "number | mom | milk",
  },
  {
    name: "a new order",
    change: () => order("mom"),
    sends: "reorderSubtasks",
    shows: "mom -1 | milk",
  },
])(
  "$name waits until the new task is made, and stays on screen",
  async ({ change, sends, shows }) => {
    const made = Promise.withResolvers<unknown>();
    const sent: string[] = [];
    const { reads, shown } = await renderList(([, name = ""]) => {
      sent.push(name);
      return sent.length === 1 ? made.promise : new Promise(() => undefined);
    });
    await act(() => reads[0]?.resolve([makeTask("milk")]));
    await act(() => {
      createTask.mutate({ id: "mom", title: "mom" });
    });
    await act(() => {
      change();
    });
    expect(sent).toEqual(["create"]);
    expect(shown()).toBe(shows);

    await act(() => made.resolve([makeTask("mom")]));
    expect(sent).toEqual(["create", sends]);
    expect(shown()).toBe(shows);
  }
);

const DAILY = {
  recurrence: { count: 2, freq: "DAILY", interval: 1 },
  startDate: Temporal.PlainDate.from("2026-12-22"),
} as const;

test.each([
  {
    by: "a new task",
    repeat: () => createTask.mutate({ id: uuidv7(), title: "mom", ...DAILY }),
  },
  {
    by: "an edit",
    repeat: () => updateTaskOrAsk({ id: "milk", scope: "this", task: DAILY }),
  },
])(
  "a change to a later day waits until the repeat set by $by is saved",
  async ({ repeat }) => {
    const made = Promise.withResolvers<unknown>();
    const sent: string[] = [];
    const { client, reads } = await renderList(([, name = ""]) => {
      sent.push(name);
      return sent.length === 1 ? made.promise : Promise.resolve([]);
    });
    await act(() => reads[0]?.resolve([makeTask("milk")]));
    await act(repeat);
    const id = String(
      client
        .getQueryData<Task[]>(TASKS_QUERY_KEY)
        ?.find(({ startDate }) => startDate?.day === 23)?.id
    );
    await act(() => {
      edit(id, { title: "ferns" });
      deleteTask.mutate({ id, scope: "this" });
    });
    expect(sent).toHaveLength(1);

    await act(() => made.resolve([]));
    expect(sent.slice(1)).toEqual(["update", "delete"]);
  }
);

test.each([
  { isOnline: true, line: "is slow" },
  { isOnline: false, line: "is dead" },
])(
  "a parent changed and then deleted while the line $line is gone at once, and nothing is said",
  async ({ isOnline }) => {
    const first = Promise.withResolvers<unknown>();
    const sent: string[] = [];
    const notifyError = mock(() => undefined);
    const call = (path: readonly string[], input: unknown) => {
      const name = String(path[1]);
      // What the server says of a task that's gone.
      const isGone = name === "update" && sent.includes("delete milk");
      sent.push(`${name} ${(input as { id: string }).id}`);
      if (isGone) {
        return Promise.reject(new Error("Task not found"));
      }
      return sent.length === 1 ? first.promise : Promise.resolve([]);
    };
    const client = await renderRow(call, notifyError);
    client.setQueryData(TASKS_QUERY_KEY, [
      makeTask("milk"),
      makeTask("shop", { parentTaskId: "milk" }),
      makeTask("mom"),
    ]);
    const seen = new Set<string | undefined>();
    const shown = () =>
      client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.map(describeTask).join();
    onlineManager.setOnline(isOnline);
    await act(() => {
      updateTask.mutate({ id: "milk", scope: "this", task: { title: "oat" } });
      updateTask.mutate({ id: "shop", scope: "this", task: { title: "bag" } });
      deleteTask.mutate({ id: "milk", scope: "this" });
      seen.add(shown());
    });
    client.getQueryCache().subscribe(() => seen.add(shown()));
    expect(sent).toEqual(isOnline ? ["update milk"] : []);

    await act(() => onlineManager.setOnline(true));
    await act(() => first.resolve([]));
    expect(sent).toEqual(["update milk", "update shop", "delete milk"]);
    expect([...seen]).toEqual(["mom"]);
    expect(notifyError).not.toHaveBeenCalled();
  }
);

test("a repeat that failed can be tried again behind edits to its later days", async () => {
  const saves: PromiseWithResolvers<unknown>[] = [];
  const { reads } = await renderList(() => {
    const save = Promise.withResolvers<unknown>();
    saves.push(save);
    return save.promise;
  });
  await act(() => reads[0]?.resolve([makeTask("milk")]));
  const newDaysId = uuidv7();
  const repeat = { id: "milk", newDaysId, scope: "this", task: DAILY } as const;
  const later = dayId(newDaysId, Temporal.PlainDate.from("2026-12-23"));
  await act(() => {
    updateTask.mutate(repeat);
    for (const title of ["ferns", "moss"]) {
      updateTask.mutate({ id: later, scope: "this", task: { title } });
    }
  });
  await act(() => saves[0]?.reject(new Error("offline")));
  await act(() => updateTask.mutate(repeat));
  // Were one of them to wait for the repeat, nothing would be saved any more.
  await act(() => saves[1]?.resolve([]));
  await act(() => saves[2]?.resolve([]));
  expect(saves).toHaveLength(4);
});

const naming = (id: string, title: string) =>
  ({ id, scope: "this", task: { title } }) as const;
/** Adds "mom" on a server that is offline until `isOnline`, or for adds. */
async function addOffline(more?: Partial<CreateTaskInput>) {
  const server = {
    isOnline: false,
    savesChanges: false,
    sent: [] as [string | undefined, unknown][],
  };
  const notifyError = mock((_error: Error, _failed?: FailedSave) => undefined);
  const client = await renderRow((path, input) => {
    server.sent.push([path[1], input]);
    if (server.savesChanges && path[1] !== "create") {
      return Promise.resolve([]);
    }
    return server.isOnline
      ? new Promise(() => undefined)
      : Promise.reject(new Error("offline"));
  }, notifyError);
  client.setQueryData(TASKS_QUERY_KEY, []);
  createTask.mutate({ id: "mom", title: "mom", ...more });
  return {
    /** The add's answer was lost: the server has the task, and lists it. */
    list: (...tasks: Task[]) => client.setQueryData(TASKS_QUERY_KEY, tasks),
    notices: () => notifyError.mock.calls.map(([, failed]) => failed),
    server,
    shown: () =>
      client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.map(describeTask),
  };
}

test("an add that fails says so once, with what was changed since, and Try again sends it all", async () => {
  const { notices, server, shown } = await addOffline();
  await act(() => {
    updateTask.mutate({
      id: "mom",
      scope: "this",
      task: { description: "About Sunday", title: "Call mom" },
    });
    updateTask.mutate({ id: "mom", scope: "this", task: { status: "done" } });
  });
  expect(notices()).toMatchObject([
    {
      changes: { status: "done" },
      notes: "About Sunday",
      title: "Couldn't add “Call mom”",
    },
  ]);
  expect(shown()).toEqual([]);
  expect(server.sent).toEqual([["create", { id: "mom", title: "mom" }]]);

  server.isOnline = true;
  await act(() => notices()[0]?.tryAgain());
  expect(shown()).toEqual(["Call mom done"]);
});

test("Try again leaves out a change from before one that was saved", async () => {
  const { list, notices, server } = await addOffline();
  await act(() => {
    updateTask.mutate(naming("mom", "Call mom"));
  });
  list(makeTask("mom"));
  server.savesChanges = true;
  await act(() => {
    updateTask.mutate(naming("mom", "Call mom on Sunday"));
  });
  server.sent.length = 0;
  await act(() => notices()[0]?.tryAgain());
  expect(server.sent.filter(([name]) => name !== "list")).toEqual([
    ["create", { id: "mom", title: "mom" }],
  ]);
});

test("a task deleted before its add failed is no news, and is deleted if it was made after all", async () => {
  const { notices, server } = await addOffline();
  server.savesChanges = true;
  await act(() => {
    deleteTask.mutate({ id: "mom", scope: "this" });
  });
  expect(notices()).toEqual([]);
  expect(server.sent.map(([name]) => name)).toEqual(["create", "delete"]);

  // Its page is still open.
  server.savesChanges = false;
  await act(() => updateTaskOrAsk(naming("mom", "Call mom")));
  expect(notices()).toMatchObject([{ title: "Couldn't add “Call mom”" }]);
});

test("one day deleted from a repeat doesn't hide that the repeat wasn't added", async () => {
  const { notices, server } = await addOffline(DAILY);
  server.savesChanges = true;
  await act(() => {
    deleteTask.mutate({ id: "mom", scope: "this" });
  });
  expect(notices()).toMatchObject([{ title: "Couldn't add “mom”" }]);
});

test("a task whose add only lost its answer can be changed, without its old changes", async () => {
  const { list, notices, server } = await addOffline();
  await act(() => updateTask.mutate(naming("mom", "Call mom")));
  expect(notices()).toHaveLength(1);
  server.isOnline = true;
  server.sent = [];
  list(makeTask("mom"));
  await act(() => updateTaskOrAsk(naming("mom", "Mom's day")));
  expect(server.sent).toEqual([["update", naming("mom", "Mom's day")]]);
});

test("an add that fails again while another task is being saved says so again, with its changes", async () => {
  const { list, notices, server, shown } = await addOffline();
  await act(() => undefined);
  list(makeTask("milk"));
  server.isOnline = true;
  await act(() => updateTask.mutate(naming("milk", "oat milk")));
  server.isOnline = false;
  await act(() => updateTaskOrAsk(naming("mom", "Call mom")));
  await act(() => notices().at(-1)?.tryAgain());
  expect(notices().map((failed) => failed?.title)).toEqual([
    "Couldn't add “mom”",
    "Couldn't add “Call mom”",
    "Couldn't add “Call mom”",
  ]);

  server.isOnline = true;
  await act(() => notices().at(-1)?.tryAgain());
  expect(shown()).toEqual(["Call mom", "oat milk"]);
});

test("a new subtask of a task that couldn't be added adds that first", async () => {
  const { server } = await addOffline();
  await act(() => undefined);
  server.isOnline = true;
  server.sent = [];
  await act(() => {
    createTask.mutate({ id: "number", parentTaskId: "mom", title: "number" });
  });
  expect(server.sent).toMatchObject([["create", { id: "mom" }]]);
});

test("a change to a task whose add failed adds it first", async () => {
  const { notices, server, shown } = await addOffline();
  await act(() => undefined);
  const change = () =>
    act(() =>
      updateTaskOrAsk({ id: "mom", scope: "this", task: { title: "Call mom" } })
    );
  await change();
  expect(notices().map((failed) => failed?.title)).toEqual([
    "Couldn't add “mom”",
    "Couldn't add “Call mom”",
  ]);

  server.isOnline = true;
  await change();
  expect(shown()).toEqual(["Call mom"]);
  expect(server.sent.at(-1)).toEqual(["create", { id: "mom", title: "mom" }]);
});

test("Try again on a subtask adds the task it's in first", async () => {
  const { notices, server, shown } = await addOffline();
  await act(() => {
    createTask.mutate({ id: "number", parentTaskId: "mom", title: "number" });
  });
  server.isOnline = true;
  await act(() => notices().at(-1)?.tryAgain());
  expect(shown()).toEqual(["mom", "number"]);
});

test.each([
  {
    what: "order",
    writeTwice: () => [order("bag", "shop"), order("shop", "bag")],
  },
  {
    what: "edit",
    writeTwice: () => [rename("milk", "oat milk"), rename("milk", "soy milk")],
  },
])(
  "a second $what waits for the first, so it's the one that stays",
  async ({ writeTwice }) => {
    const first = Promise.withResolvers<unknown>();
    const call = mock((): Promise<unknown> => first.promise);
    await renderRow(call);
    await act(() => {
      writeTwice();
    });
    expect(call).toHaveBeenCalledTimes(1);
    await act(() => first.resolve(null));
    expect(call).toHaveBeenCalledTimes(2);
  }
);

// "Make subtask" does both: it adds the subtask and takes the item off its
// parent's checklist.
test("an edit that fails after an add did leaves the add out", async () => {
  const client = await renderRow(() => Promise.reject(new Error("offline")));
  const parent = { description: "- [ ] Call mom", id: "trip", tags: [] };
  client.setQueryData<unknown[]>(TASKS_QUERY_KEY, [parent]);
  await act(async () => {
    await Promise.allSettled([
      createTask.mutateAsync({
        id: "mom",
        parentTaskId: "trip",
        title: "Call mom",
      }),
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
