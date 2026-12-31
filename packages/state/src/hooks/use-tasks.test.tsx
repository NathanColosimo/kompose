import { afterAll, afterEach, expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { createORPCClient } from "@orpc/client";
import {
  defaultScheduler,
  notifyManager,
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from "@tanstack/react-query";
import { createStore, Provider, useAtomValue, useSetAtom } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { currentDateAtom, eventWindowsAtom } from "../atoms/current-date";
import { TASKS_QUERY_KEY, tasksQueryOptions } from "../atoms/tasks";
import { stateConfigAtom } from "../config";
import { equalSplit } from "../task-blocks";
import { todayPlainDate } from "../temporal-utils";
import type { TaskSections } from "./use-task-sections";
import { useTaskSections } from "./use-task-sections";
import {
  useAddTime,
  useCalendarTasks,
  useTaskBlocks,
  useTaskMutations,
} from "./use-tasks";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
// As both apps do.
notifyManager.setScheduler(queueMicrotask);
afterAll(() => {
  notifyManager.setScheduler(defaultScheduler);
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => renderer?.unmount());
});

let mutations: ReturnType<typeof useTaskMutations>;
let writes: ReturnType<typeof useTaskBlocks>;
let adding: ReturnType<typeof useAddTime>;
function Row() {
  writes = useTaskBlocks();
  adding = useAddTime(task as unknown as Task);
  mutations = useTaskMutations();
  return null;
}

let calendar: ReturnType<typeof useCalendarTasks>;
let statuses: Record<string, string>;
let sections: TaskSections;
let goTo: (date: Temporal.PlainDate) => void;
function Calendar() {
  goTo = useSetAtom(currentDateAtom);
  mutations = useTaskMutations();
  calendar = useCalendarTasks(useAtomValue(eventWindowsAtom));
  statuses = Object.fromEntries(
    calendar.tasks.map(({ id, status }) => [id, status])
  );
  sections = useTaskSections({
    targetDate: useAtomValue(currentDateAtom),
    tasks: calendar.tasks,
  }).sections;
  return null;
}

async function setup(
  call = mock(),
  notifyError = mock(),
  screen = <Row />,
  date = todayPlainDate()
) {
  const client = new QueryClient();
  const store = createStore();
  store.set(currentDateAtom, date);
  store.set(queryClientAtom, client);
  store.set(stateConfigAtom, {
    notifyError,
    orpc: createORPCClient<AppRouterClient>({ call }),
  });
  await act(() => {
    renderer = create(
      <Provider store={store}>
        <QueryClientProvider client={client}>{screen}</QueryClientProvider>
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

test("a new block can be marked worked before the split saves, without a list refresh in between", async () => {
  const split = Promise.withResolvers<void>();
  const mark = Promise.withResolvers<void>();
  const call = mock((path: string[], _input: unknown) =>
    path.at(-1) === "split" ? split.promise : mark.promise
  );
  const client = await setup(call);
  client.setQueryData(TASKS_QUERY_KEY, [task]);
  const current = () => client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.[0];
  await act(() => {
    writes.splitTask.mutate({ taskId, blocks: equalSplit(slot, 2) });
  });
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
    mark.resolve();
  });
  expect(client.getQueryState(TASKS_QUERY_KEY)?.isInvalidated).toBe(true);
});

test("list reads during a save keep the block worked until the last write refreshes it", async () => {
  const block = { ...slot, id: uuidv7(), done: false };
  const before = { ...task, blocks: [block] };
  const mark = Promise.withResolvers<void>();
  const list = mock(async () => [before]);
  const call = mock((path: string[]) => {
    if (path.at(-1) === "list") {
      return list();
    }
    return path.at(-1) === "updateBlock" ? mark.promise : Promise.resolve();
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
  expect(list).toHaveBeenCalledTimes(1);
  expect(observer.getCurrentResult().data?.[0]?.blocks[0]?.done).toBe(true);
  const refreshed = Promise.withResolvers<(typeof before)[]>();
  list.mockReturnValueOnce(refreshed.promise);
  await act(() => mark.resolve());
  await act(() => refreshed.resolve([]));
  expect(list).toHaveBeenCalledTimes(2);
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
  const putBack = mock();
  await act(() => {
    writes.updateBlock.mutate(
      { taskId, blockId: block.id, block: { startDate: day.add({ days: 1 }) } },
      { onError: putBack }
    );
  });
  expect(putBack).toHaveBeenCalledTimes(1);
  expect(notify.mock.calls[0]?.[0]?.message).toBe(
    "Outside Field trip range: start Dec 16 - due Dec 16"
  );
  expect(client.getQueryData(TASKS_QUERY_KEY)).toBe(before);
  expect(call).not.toHaveBeenCalled();
});

test("a failed Add time returns the draft, and marking the block worked, which fails behind it, brings nothing back", async () => {
  const request = Promise.withResolvers<void>();
  const call = mock((path: string[], _input: unknown) =>
    path.at(-1) === "addBlock"
      ? request.promise
      : Promise.reject(new Error("No such block"))
  );
  const notify = mock();
  const client = await setup(call, notify);
  client.setQueryData(TASKS_QUERY_KEY, [task]);
  const draft = {
    ...slot,
    startDate: day.add({ days: 1 }),
    durationMinutes: 45,
  };
  await act(() => adding.setBlock({ ...draft, durationMinutes: 1441 }));
  expect(adding.error).toBe("Enter no more than 24 hours (1,440 minutes).");
  await act(() => adding.setBlock(draft));
  expect(adding.error).toBeFalsy();
  await act(() => adding.submit());
  const next = client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.[0];
  expect(adding.block).toBeNull();
  expect(next?.blocks.map((b) => b.done)).toEqual([false, false]);
  expect(next?.durationMinutes).toBe(120);
  expect(call.mock.calls[0]?.[1]).toMatchObject({
    firstBlockId: next?.blocks[0]?.id,
    block: { id: next?.blocks[1]?.id },
  });
  const original = next?.blocks[0] ?? expect.unreachable();
  await act(() => {
    writes.updateBlock.mutate({
      taskId,
      blockId: original.id,
      block: { done: true },
    });
  });
  expect(
    client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.[0]?.durationMinutes
  ).toBe(45);
  await act(() => request.reject(new Error("Unable to save")));
  expect(adding.block).toEqual({ ...draft, id: expect.any(String) });
  expect(notify.mock.calls.map(([err]) => err.message)).toEqual([
    "Unable to save",
    "No such block",
  ]);
  expect(client.getQueryData(TASKS_QUERY_KEY)).toEqual([task]);
});

test("deleting the last parent block cannot strand a subtask before its start", async () => {
  const call = mock();
  const notify = mock();
  const client = await setup(call, notify);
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
    writes.deleteBlock.mutate({ blockId: block.id, taskId });
  });
  expect(notify.mock.calls[0]?.[0]?.message).toBe(
    "Outside Report range: start Dec 16. Subtasks outside this range: Outline, Research."
  );
  expect(client.getQueryData(TASKS_QUERY_KEY)).toBe(before);
  expect(call).not.toHaveBeenCalled();
});

test("a second split is refused while the first is still saving", async () => {
  const request = Promise.withResolvers<void>();
  const call = mock(() => request.promise);
  const notify = mock();
  const client = await setup(call, notify);
  client.setQueryData(TASKS_QUERY_KEY, [task]);
  const split = { taskId, blocks: equalSplit(slot, 2) };
  await act(() => {
    writes.splitTask.mutate(split);
    writes.splitTask.mutate(split);
  });
  expect(notify.mock.calls[0]?.[0]?.message).toContain("already has blocks");
  expect(
    client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.[0]?.blocks
  ).toHaveLength(2);
  await act(() => request.resolve());
  expect(call).toHaveBeenCalledTimes(1);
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
  const mark = Promise.withResolvers<void>();
  const list = Promise.withResolvers<unknown[]>();
  const client = await setup(mock(() => mark.promise));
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
  await act(() => mark.resolve());
  list.resolve(before);
  await read;
  expect(client.getQueryState(TASKS_QUERY_KEY)?.isInvalidated).toBe(true);
  expect(
    client.getQueryData<Task[]>(TASKS_QUERY_KEY)?.[0]?.blocks[0]?.done
  ).toBe(true);
});

const repeat = {
  ...task,
  createdAt: task.updatedAt,
  seriesMasterId: "series",
  status: "todo",
};
const tick = () =>
  mutations.updateTask.mutate({
    id: "ticked",
    scope: "this",
    task: { status: "done" },
  });

test("a calendar far from today changes its repeating tasks at once, keeps that through a refresh, and brings back one that wasn't deleted", async () => {
  const date = todayPlainDate().subtract({ years: 2 });
  const near = { ...repeat, id: "near", startDate: todayPlainDate() };
  const far = ["ticked", "deleted", "left"].map((id) => ({
    ...repeat,
    id,
    startDate: date,
  }));
  const failed = Promise.withResolvers<unknown>();
  const call = mock((path: string[], input?: { params?: object }) => {
    if (path.at(-1) === "list") {
      return Promise.resolve(input?.params ? far : [near]);
    }
    return path.at(-1) === "delete" ? failed.promise : new Promise(mock());
  });
  const client = await setup(call, mock(), <Calendar />, date);
  expect(statuses).toEqual({ deleted: "todo", left: "todo", ticked: "todo" });
  // Overdue reads this list.
  expect(client.getQueryData<unknown>(TASKS_QUERY_KEY)).toEqual([near]);

  await act(() => {
    tick();
    mutations.updateTask.mutate({
      id: "near",
      scope: "this",
      task: { startDate: date },
    });
    mutations.deleteTask.mutate({ id: "deleted", scope: "this" });
  });
  expect(statuses).toEqual({ left: "todo", near: "todo", ticked: "done" });
  await act(() => client.invalidateQueries({ queryKey: TASKS_QUERY_KEY }));
  expect(statuses).toEqual({ left: "todo", near: "todo", ticked: "done" });

  await act(() => failed.reject(new Error("Offline")));
  expect(statuses).toEqual({
    deleted: "todo",
    left: "todo",
    near: "todo",
    ticked: "done",
  });
});

test("a far day ticked while the calendar opens another month stays ticked", async () => {
  const date = todayPlainDate().add({ years: 1 }).with({ day: 15 });
  let answer = Promise.resolve();
  const far = [{ ...repeat, id: "ticked", startDate: date }];
  const call = mock((path: string[], input?: { params?: object }) =>
    path.at(-1) === "list"
      ? answer.then(() => (input?.params ? far : []))
      : new Promise(mock())
  );
  await setup(call, mock(), <Calendar />, date);
  answer = new Promise(mock());
  await act(() => goTo(date.with({ day: 28 })));
  expect(statuses).toEqual({ ticked: "todo" });
  await act(tick);
  expect(statuses).toEqual({ ticked: "done" });

  // Its answer is from before the save.
  answer = Promise.resolve();
  await act(() => goTo(date.with({ day: 4 })));
  expect(statuses).toEqual({ ticked: "done" });
});

test("a calendar tells when the far days it shows couldn't be read", async () => {
  const call = mock((_path: string[], input?: { params?: object }) =>
    input?.params ? Promise.reject(new Error("Offline")) : Promise.resolve([])
  );
  const client = await setup(call, mock(), <Calendar />);
  client.setDefaultOptions({ queries: { retry: false } });
  expect(calendar.hasFailed).toBe(false);
  await act(() => goTo(todayPlainDate().add({ years: 1 })));
  expect(calendar.hasFailed).toBe(true);
});

test("the sidebar lists a far day's repeating tasks, and one done that day whose own day was long before", async () => {
  const date = todayPlainDate().subtract({ years: 2 });
  const late = {
    ...repeat,
    completedAt: date.toZonedDateTime(Temporal.Now.timeZoneId()).toInstant(),
    id: "late",
    startDate: date.subtract({ months: 3 }),
    status: "done",
  };
  const call = mock((_path: string[], input?: { params?: object }) =>
    Promise.resolve(
      input?.params ? [{ ...repeat, id: "planned", startDate: date }] : [late]
    )
  );
  await setup(call, mock(), <Calendar />, date);
  expect(sections.plannedTasks.map(({ id }) => id)).toEqual(["planned"]);
  expect(sections.doneTasks.map(({ id }) => id)).toEqual(["late"]);
});

test("a calendar opened far from today shows what the list has until its days are read", async () => {
  const date = todayPlainDate().add({ days: 49 });
  const call = mock((_path: string[], input?: { params?: object }) =>
    input?.params
      ? new Promise(mock())
      : Promise.resolve([{ ...repeat, id: "listed", startDate: date }])
  );
  await setup(call, mock(), <Calendar />, date);
  expect(statuses).toEqual({ listed: "todo" });
});
