import { afterAll, afterEach, expect, mock, test } from "bun:test";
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
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { TASKS_QUERY_KEY, tasksQueryOptions } from "../atoms/tasks";
import { stateConfigAtom } from "../config";
import { useTaskBlocks, useTaskMutations, useTaskTime } from "./use-tasks";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => renderer?.unmount());
});

let mutations: ReturnType<typeof useTaskMutations>;
let writes: ReturnType<typeof useTaskBlocks>;
let editor: ReturnType<typeof useTaskTime>;
const beforeWrite = mock();
function Row() {
  writes = useTaskBlocks(undefined, beforeWrite);
  editor = useTaskTime(taskId);
  mutations = useTaskMutations();
  return null;
}

async function setup(call = mock(), notifyError = mock()) {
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
  const client = await setup();
  expect(
    client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey)
  ).toEqual([]);
});

const day = Temporal.PlainDate.from("2026-12-16");
const slot = {
  startDate: day,
  startTime: Temporal.PlainTime.from("14:00"),
  durationMinutes: 120,
};
const taskId = uuidv7();
const task = {
  ...slot,
  id: taskId,
  blocks: [],
  dueDate: null,
  parentTaskId: null,
  updatedAt: Temporal.Instant.from("2026-12-01T00:00Z"),
};

test("a new block can be confirmed before the split saves, without a list refresh in between", async () => {
  beforeWrite.mockClear();
  const split = Promise.withResolvers<void>();
  const confirm = Promise.withResolvers<void>();
  const call = mock((path: string[], _input: unknown) =>
    path.at(-1) === "split" ? split.promise : confirm.promise
  );
  const client = await setup(call);
  client.setQueryData(TASKS_QUERY_KEY, [task]);
  const current = () => client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.[0];
  const first = { ...slot, durationMinutes: 60 };
  await act(() => {
    writes.splitTask.mutate({
      taskId,
      blocks: [first, { ...first, startDate: day.add({ days: 1 }) }],
    });
  });
  expect(beforeWrite).toHaveBeenCalledTimes(1);
  const block = current()?.blocks[0];
  if (!block) {
    throw new Error("Split did not show up");
  }
  expect(current()?.durationMinutes).toBe(60);
  expect(current()?.updatedAt.equals(task.updatedAt)).toBe(false);
  expect(call.mock.calls[0]?.[1]).toMatchObject({
    blocks: [{ id: block.id }, { id: current()?.blocks[1]?.id }],
  });
  await act(() => {
    writes.updateBlock.mutate({
      taskId,
      blockId: block.id,
      block: { done: true },
    });
  });
  expect(current()?.startDate?.toString()).toBe("2026-12-17");
  expect(call).toHaveBeenCalledTimes(1);
  await act(() => {
    split.resolve();
  });
  expect(call).toHaveBeenCalledTimes(2);
  expect(client.getQueryState(TASKS_QUERY_KEY)?.isInvalidated).toBe(false);
  await act(() => {
    confirm.resolve();
  });
  expect(client.getQueryState(TASKS_QUERY_KEY)?.isInvalidated).toBe(true);
});

test("list reads during a save keep the confirmation until the last write refreshes it", async () => {
  const block = { ...slot, id: uuidv7(), done: false };
  const before = { ...task, blocks: [block] };
  const confirm = Promise.withResolvers<void>();
  const list = mock(async () => [before]);
  const call = mock((path: string[]) => {
    if (path.at(-1) === "list") {
      return list();
    }
    return path.at(-1) === "updateBlock" ? confirm.promise : Promise.resolve();
  });
  const client = await setup(call);
  client.setQueryData(TASKS_QUERY_KEY, [before]);
  const observer = new QueryObserver(
    client,
    tasksQueryOptions(createORPCClient<AppRouterClient>({ call }))
  );
  const stop = observer.subscribe(mock());
  await act(() => {
    writes.updateBlock.mutate({
      taskId,
      blockId: block.id,
      block: { done: true },
    });
  });
  await observer.refetch();
  expect(observer.getCurrentResult().data?.[0]?.blocks[0]?.done).toBe(true);
  await act(() => {
    mutations.deleteTask.mutate({ id: uuidv7(), scope: "this" });
  });
  expect(list).toHaveBeenCalledTimes(2);
  expect(observer.getCurrentResult().data?.[0]?.blocks[0]?.done).toBe(true);
  const refreshed = Promise.withResolvers<(typeof before)[]>();
  list.mockReturnValueOnce(refreshed.promise);
  await act(() => confirm.resolve());
  await act(() => refreshed.resolve([]));
  expect(list).toHaveBeenCalledTimes(3);
  expect(observer.getCurrentResult().data).toEqual([]);
  stop();
});

test("dragging outside the parent is refused locally, but detaching allows the same move", async () => {
  const call = mock();
  const notify = mock();
  const client = await setup(call, notify);
  const parent = { ...task, id: uuidv7(), title: "Field trip", dueDate: day };
  const before = [parent, { ...task, parentTaskId: parent.id }];
  client.setQueryData(TASKS_QUERY_KEY, before);
  const putBack = mock();
  const startDate = day.add({ days: 1 });
  await act(() => {
    mutations.updateTask.mutate(
      { id: taskId, scope: "this", task: { startDate } },
      { onError: putBack }
    );
  });
  expect(putBack).toHaveBeenCalledTimes(1);
  expect(notify.mock.calls[0]?.[0]?.message).toBe(
    "Outside Field trip range: start Dec 16 - due Dec 16"
  );
  expect(client.getQueryData(TASKS_QUERY_KEY)).toBe(before);
  expect(call).not.toHaveBeenCalled();
  await act(() => {
    mutations.updateTaskOrAsk({
      id: taskId,
      scope: "this",
      task: { startDate, parentTaskId: null },
    });
  });
  expect(call).toHaveBeenCalledTimes(1);
});

test("moving and finishing subtasks stamps all changed rows together", async () => {
  const client = await setup();
  const child = { ...task, parentTaskId: taskId, status: "done" };
  client.setQueryData(TASKS_QUERY_KEY, [
    task,
    { ...child, id: uuidv7() },
    { ...child, id: uuidv7() },
    { ...child, id: uuidv7(), startDate: null, status: "todo" },
    { ...child, id: uuidv7(), startDate: null },
  ]);
  await act(() => {
    mutations.updateTask.mutate({
      id: taskId,
      task: { startDate: day.add({ days: 1 }), status: "done" },
      completeOpenSubtasks: true,
      moveSubtasksInside: true,
      scope: "this",
    });
  });
  const times = client
    .getQueryData<Task[]>(TASKS_QUERY_KEY)
    ?.map((t) => t.updatedAt.toString());
  const now = times?.[0] ?? expect.unreachable();
  expect(now).not.toBe(task.updatedAt.toString());
  expect(times).toEqual([now, now, now, now, task.updatedAt.toString()]);
});

test("a block outside its parent's dates leaves the cache and server alone", async () => {
  const call = mock();
  const notify = mock();
  const client = await setup(call, notify);
  const parent = { ...task, id: uuidv7(), title: "Field trip", dueDate: day };
  const block = { ...slot, id: uuidv7(), done: false };
  const before = [
    parent,
    { ...task, parentTaskId: parent.id, blocks: [block] },
  ];
  client.setQueryData(TASKS_QUERY_KEY, before);
  beforeWrite.mockClear();
  const putBack = mock();
  await act(() => {
    writes.updateBlock.mutate(
      { taskId, blockId: block.id, block: { startDate: day.add({ days: 1 }) } },
      { onError: putBack }
    );
  });
  expect(putBack).toHaveBeenCalledTimes(1);
  expect(beforeWrite).not.toHaveBeenCalled();
  expect(notify.mock.calls[0]?.[0]?.message).toBe(
    "Outside Field trip range: start Dec 16 - due Dec 16"
  );
  expect(client.getQueryData(TASKS_QUERY_KEY)).toBe(before);
  expect(call).not.toHaveBeenCalled();
});

test("Add time keeps the original slot open and returns the draft on failure", async () => {
  const request = Promise.withResolvers<void>();
  const call = mock((path: string[], _input: unknown) =>
    path.at(-1) === "addBlock" ? request.promise : Promise.resolve()
  );
  const client = await setup(call);
  client.setQueryData(TASKS_QUERY_KEY, [task]);
  const draft = {
    ...slot,
    startDate: day.add({ days: 1 }),
    durationMinutes: 45,
  };
  await act(() => editor.open(slot, day));
  await act(() => editor.submit(draft));
  const next = client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.[0];
  expect(editor.adding).toBeNull();
  expect(next?.blocks.map((b) => b.done)).toEqual([false, false]);
  expect(next?.durationMinutes).toBe(120);
  expect(call.mock.calls[0]?.[1]).toMatchObject({
    firstBlockId: next?.blocks[0]?.id,
    block: { id: next?.blocks[1]?.id },
  });
  const original = next?.blocks[0] ?? expect.unreachable();
  await act(() => {
    editor.writes.updateBlock.mutate({
      taskId,
      blockId: original.id,
      block: { done: true },
    });
  });
  expect(
    client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.[0]?.durationMinutes
  ).toBe(45);
  await act(() => request.reject(new Error("Unable to save")));
  expect(editor.adding).toEqual(draft);
  expect(editor.error).toBe("Unable to save");
  expect(client.getQueryData(TASKS_QUERY_KEY)).toEqual([task]);
});

test("deleting the last parent block cannot strand a subtask before its start", async () => {
  const call = mock();
  const client = await setup(call);
  const block = { ...slot, id: uuidv7(), done: false };
  const before = [
    { ...task, title: "Report", blocks: [block] },
    ...["Research", "Outline"].map((title) => ({
      ...task,
      id: uuidv7(),
      title,
      parentTaskId: taskId,
      startDate: day.subtract({ days: 1 }),
    })),
  ];
  client.setQueryData(TASKS_QUERY_KEY, before);
  await act(() => {
    editor.writes.deleteBlock.mutate({ blockId: block.id, taskId });
  });
  expect(editor.error).toBe(
    "Outside Report range: start Dec 16. Subtasks outside this range: Outline, Research."
  );
  expect(client.getQueryData(TASKS_QUERY_KEY)).toBe(before);
  expect(call).not.toHaveBeenCalled();
});

test("a second split is refused while the first is still saving", async () => {
  const request = Promise.withResolvers<void>();
  const call = mock(() => request.promise);
  const client = await setup(call);
  client.setQueryData(TASKS_QUERY_KEY, [task]);
  const split = {
    taskId,
    blocks: [slot, { ...slot, startDate: day.add({ days: 1 }) }],
  };
  await act(() => {
    editor.writes.splitTask.mutate(split);
    editor.writes.splitTask.mutate(split);
  });
  expect(editor.error).toContain("already has blocks");
  expect(
    client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.[0]?.blocks
  ).toHaveLength(2);
  await act(() => request.resolve());
  expect(call).toHaveBeenCalledTimes(1);
});

test("an oversized custom duration asks for a valid number of minutes", async () => {
  const client = await setup();
  client.setQueryData(TASKS_QUERY_KEY, [task]);
  await act(() => editor.open(slot, day));
  await act(() =>
    editor.submit({ ...slot, durationMinutes: Number.MAX_SAFE_INTEGER + 1 })
  );
  expect(editor.error).toContain("valid whole number of minutes");
  expect(editor.adding).not.toBeNull();
});

test("a failed Add time after the editor closes reaches the app", async () => {
  const request = Promise.withResolvers<void>();
  const notify = mock();
  const client = await setup(
    mock(() => request.promise),
    notify
  );
  client.setQueryData(TASKS_QUERY_KEY, [task]);
  await act(() => editor.submit(slot));
  await act(() => renderer?.unmount());
  const error = new Error("Unable to save");
  await act(() => request.reject(error));
  expect(notify).toHaveBeenCalledWith(error);
});

test("a slow first reorder cannot overwrite the next subtask order", async () => {
  const first = Promise.withResolvers<void>();
  const save = mock().mockReturnValueOnce(first.promise);
  await setup(save);
  const earlier = { parentTaskId: taskId, subtaskIds: ["b", "a", "c"] };
  const latest = { parentTaskId: taskId, subtaskIds: ["b", "c", "a"] };
  await act(() => {
    mutations.reorderSubtasks.mutate(earlier);
    mutations.reorderSubtasks.mutate(latest);
  });
  expect(save).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0]?.[1]).toEqual(earlier);
  await act(() => first.resolve());
  expect(save.mock.calls[1]?.[1]).toEqual(latest);
});

test("a new subtask stays ahead of the parent when its save answers", async () => {
  const request = Promise.withResolvers<unknown>();
  const client = await setup(mock(() => request.promise));
  client.setQueryData(TASKS_QUERY_KEY, [{ ...task, title: "Report" }]);
  const input = { title: "Outline", parentTaskId: taskId };
  const titles = () =>
    client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.map((t) => t.title);
  await act(() => {
    mutations.createTask.mutate(input);
  });
  expect(titles()).toEqual(["Outline", "Report"]);
  await act(() => request.resolve([{ ...task, ...input, id: uuidv7() }]));
  expect(titles()).toEqual(["Outline", "Report"]);
});

test("a list read with no observer cannot mark a pre-save answer fresh", async () => {
  const confirm = Promise.withResolvers<void>();
  const list = Promise.withResolvers<unknown[]>();
  const client = await setup(mock(() => confirm.promise));
  const block = { ...slot, id: uuidv7(), done: false };
  const before = [{ ...task, blocks: [block] }];
  client.setQueryData(TASKS_QUERY_KEY, before);
  await act(() => {
    writes.updateBlock.mutate({
      taskId,
      blockId: block.id,
      block: { done: true },
    });
  });
  const read = client.prefetchQuery({
    queryKey: TASKS_QUERY_KEY,
    queryFn: () => list.promise,
  });
  await act(() => confirm.resolve());
  list.resolve(before);
  await read;
  expect(client.getQueryState(TASKS_QUERY_KEY)?.isInvalidated).toBe(true);
  expect(
    client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.[0]?.blocks[0]?.done
  ).toBe(true);
});
