import { afterAll, afterEach, expect, mock, test, vi } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task, TaskList } from "@kompose/api/routers/task/contract";
import { dayId } from "@kompose/api/routers/task/series";
import { createORPCClient, ORPCError } from "@orpc/client";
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
import {
  cachedTasks,
  TASKS_QUERY_KEY,
  tasksQueryOptions,
} from "../atoms/tasks";
import { stateConfigAtom } from "../config";
import { keepUnchanged } from "../keep-unchanged";
import { equalSplit } from "../task-blocks";
import { todayPlainDate } from "../temporal-utils";
import { setupReactAct } from "./setup-react-act";
import type { TaskSections } from "./use-task-sections";
import { useTaskSections } from "./use-task-sections";
import {
  useAddTime,
  useCalendarTasks,
  useTaskBlocks,
  useTaskMutations,
} from "./use-tasks";

setupReactAct();
// As both apps do.
notifyManager.setScheduler(queueMicrotask);
afterAll(() => {
  notifyManager.setScheduler(defaultScheduler);
});

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => renderer?.unmount());
});

let mutations: ReturnType<typeof useTaskMutations>;
let writes: ReturnType<typeof useTaskBlocks>;
let adding: ReturnType<typeof useAddTime>;
function Row({ shown = task }) {
  writes = useTaskBlocks();
  adding = useAddTime(shown as unknown as Task);
  mutations = useTaskMutations();
  return null;
}

let statuses: Record<string, string>;
let sections: TaskSections;
let goTo: (date: Temporal.PlainDate) => void;
function Calendar() {
  goTo = useSetAtom(currentDateAtom);
  mutations = useTaskMutations();
  const tasks = useCalendarTasks(useAtomValue(eventWindowsAtom));
  statuses = Object.fromEntries(tasks.map(({ id, status }) => [id, status]));
  sections = useTaskSections({
    targetDate: useAtomValue(currentDateAtom),
    tasks,
  }).sections;
  return null;
}

/** The server's answer: the tasks, and the rules of the repeating ones. */
const listOf = (tasks: unknown[], rules: unknown[] = []) => ({
  repeats: { rules, taken: [] },
  tasks,
});

async function setup(
  call = mock(),
  notifyError = mock(),
  screen = <Row />,
  date = todayPlainDate()
) {
  const client = new QueryClient({
    defaultOptions: { queries: { structuralSharing: keepUnchanged } },
  });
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
  client.setQueryData(TASKS_QUERY_KEY, listOf([task]));
  const current = () => cachedTasks(client)?.[0];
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
  const list = mock(async () => listOf([before]));
  const call = mock((path: string[]) => {
    if (path.at(-1) === "list") {
      return list();
    }
    return path.at(-1) === "updateBlock" ? mark.promise : Promise.resolve();
  });
  const client = await setup(call);
  client.setQueryData(TASKS_QUERY_KEY, listOf([before]));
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
  expect(observer.getCurrentResult().data?.tasks[0]?.blocks[0]?.done).toBe(
    true
  );
  await act(() => {
    mutations.deleteTask.mutate({ id: uuidv7(), scope: "this" });
  });
  expect(list).toHaveBeenCalledTimes(1);
  expect(observer.getCurrentResult().data?.tasks[0]?.blocks[0]?.done).toBe(
    true
  );
  const refreshed = Promise.withResolvers<ReturnType<typeof listOf>>();
  list.mockReturnValueOnce(refreshed.promise);
  await act(() => mark.resolve());
  await act(() => refreshed.resolve(listOf([])));
  expect(list).toHaveBeenCalledTimes(2);
  expect(observer.getCurrentResult().data?.tasks).toEqual([]);
  stop();
});

test("dragging outside the parent is refused locally, but detaching allows the same move", async () => {
  const call = mock();
  const notify = mock();
  const client = await setup(call, notify);
  const parent = { ...task, id: uuidv7(), title: "Field trip", dueDate: day };
  const before = listOf([parent, { ...task, parentTaskId: parent.id }]);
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
  client.setQueryData(
    TASKS_QUERY_KEY,
    listOf([
      task,
      { ...child, id: uuidv7() },
      { ...child, id: uuidv7() },
      { ...child, id: uuidv7(), startDate: null, status: "todo" },
      { ...child, id: uuidv7(), startDate: null },
    ])
  );
  await act(() => {
    mutations.updateTask.mutate({
      id: taskId,
      task: { startDate: day.add({ days: 1 }), status: "done" },
      completeOpenSubtasks: true,
      moveSubtasksInside: true,
      scope: "this",
    });
  });
  const times = cachedTasks(client)?.map((t) => t.updatedAt.toString());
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
  const before = listOf([
    parent,
    { ...task, parentTaskId: parent.id, blocks: [block] },
  ]);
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

test("Add time saves a typed time with the block, or neither, and marking the block worked, which fails behind it, brings nothing back", async () => {
  const request = Promise.withResolvers<void>();
  const call = mock((path: string[], _input: unknown) =>
    path.at(-1) === "split"
      ? request.promise
      : Promise.reject(new ORPCError("NOT_FOUND", { message: "No such block" }))
  );
  const notify = mock();
  const typed = { ...slot, durationMinutes: 90 };
  const client = await setup(
    call,
    notify,
    <Row shown={{ ...task, ...typed }} />
  );
  client.setQueryData(TASKS_QUERY_KEY, listOf([task]));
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
  const next = cachedTasks(client)?.[0];
  expect(adding.block).toBeNull();
  expect(next?.blocks.map((b) => b.done)).toEqual([false, false]);
  expect(next?.durationMinutes).toBe(90);
  expect(call.mock.calls.map(([, input]) => input)).toEqual([
    {
      blocks: [
        { ...typed, id: next?.blocks[0]?.id },
        { ...draft, id: next?.blocks[1]?.id },
      ],
      taskId,
    },
  ]);
  const original = next?.blocks[0] ?? expect.unreachable();
  await act(() => {
    writes.updateBlock.mutate({
      taskId,
      blockId: original.id,
      block: { done: true },
    });
  });
  expect(cachedTasks(client)?.[0]?.durationMinutes).toBe(45);
  await act(() =>
    request.reject(new ORPCError("BAD_REQUEST", { message: "Unable to save" }))
  );
  expect(adding.block).toEqual({ ...draft, id: expect.any(String) });
  expect(notify.mock.calls.map(([err]) => err.message)).toEqual([
    "Unable to save",
    "No such block",
  ]);
  expect(client.getQueryData(TASKS_QUERY_KEY)).toEqual(listOf([task]));
});

test("deleting the last parent block cannot strand a subtask before its start", async () => {
  const call = mock();
  const notify = mock();
  const client = await setup(call, notify);
  const block = { ...slot, id: uuidv7(), done: false };
  const before = listOf([
    { ...task, title: "Report", blocks: [block] },
    ...["Research", "Outline"].map((title) => ({
      ...task,
      id: uuidv7(),
      title,
      parentTaskId: taskId,
      startDate: day.subtract({ days: 1 }),
    })),
  ]);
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
  client.setQueryData(TASKS_QUERY_KEY, listOf([task]));
  const split = { taskId, blocks: equalSplit(slot, 2) };
  await act(() => {
    writes.splitTask.mutate(split);
    writes.splitTask.mutate(split);
  });
  expect(notify.mock.calls[0]?.[0]?.message).toContain("already has blocks");
  expect(cachedTasks(client)?.[0]?.blocks).toHaveLength(2);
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

test("a task added without a connection is sent again as the same one, before what was done to it", async () => {
  vi.useFakeTimers();
  const call = mock((_path: string[], _input: unknown) => Promise.resolve([]));
  call.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const notify = mock();
  const client = await setup(call, notify);
  client.setQueryData(TASKS_QUERY_KEY, listOf([]));
  await act(() => {
    mutations.createTask.mutate({ title: "Buy milk" });
  });
  const id = cachedTasks(client)?.[0]?.id ?? expect.unreachable();
  await act(() => tick(id));
  expect(call).toHaveBeenCalledTimes(1);
  await act(() => {
    vi.advanceTimersByTime(1000);
  });
  vi.useRealTimers();
  expect(call.mock.calls.slice(0, 3).map(([, sent]) => sent)).toMatchObject([
    { id, title: "Buy milk" },
    { id, title: "Buy milk" },
    { id, task: { status: "done" } },
  ]);
  expect(notify).not.toHaveBeenCalled();
});

test("an item made a subtask leaves the checklist at once, and comes back if it's refused", async () => {
  const request = Promise.withResolvers<unknown>();
  const client = await setup(mock(() => request.promise));
  const checklist = [
    { done: true, text: "Outline" },
    { done: false, text: "Draft" },
  ];
  client.setQueryData(
    TASKS_QUERY_KEY,
    listOf([{ ...task, checklist, title: "Report" }])
  );
  const shown = () =>
    cachedTasks(client)?.map((t) => [t.title, t.checklist.length]);
  await act(() => {
    mutations.createTask.mutate({
      parentChecklist: checklist.slice(1),
      parentTaskId: taskId,
      title: "Outline",
    });
  });
  expect(shown()).toEqual([
    ["Report", 1],
    ["Outline", 0],
  ]);
  await act(() => request.reject(new ORPCError("BAD_REQUEST")));
  expect(shown()).toEqual([["Report", 2]]);
});

test("an add taken back without a connection leaves the list at once", async () => {
  const call = mock(() => new Promise(mock()));
  const client = await setup(call);
  client.setQueryData(TASKS_QUERY_KEY, listOf([]));
  await act(() => {
    const id = mutations.createTask.mutate({ title: "Buy milk" });
    mutations.deleteTask.mutate({ id, scope: "this" });
  });
  expect(cachedTasks(client)).toEqual([]);
  expect(call).toHaveBeenCalledTimes(1);
});

test("a new subtask stays under its task when its save answers", async () => {
  const request = Promise.withResolvers<unknown>();
  const client = await setup(mock(() => request.promise));
  const parent = { ...task, title: "Report" };
  client.setQueryData(TASKS_QUERY_KEY, listOf([parent]));
  const input = { title: "Outline", parentTaskId: taskId };
  await act(() => {
    mutations.createTask.mutate(input);
  });
  const titles = () => cachedTasks(client)?.map((t) => t.title);
  expect(titles()).toEqual(["Report", "Outline"]);
  await act(() => request.resolve([{ ...task, ...input, id: uuidv7() }]));
  expect(titles()).toEqual(["Report", "Outline"]);
});

test("trying a refused title again doesn't undo a newer one", async () => {
  const call = mock((_path: string[], _input: unknown) => Promise.resolve([]));
  call.mockRejectedValueOnce(new ORPCError("INTERNAL_SERVER_ERROR"));
  const notify = mock();
  const client = await setup(call, notify);
  client.setQueryData(TASKS_QUERY_KEY, listOf([{ ...task, tags: [] }]));
  const rename = (title: string) =>
    act(() =>
      mutations.updateTask.mutate({
        id: taskId,
        scope: "this",
        task: { title },
      })
    );
  await rename("Refused");
  await rename("Newer");
  const tryAgain: () => void = notify.mock.calls[0]?.[1];
  await act(tryAgain);
  expect(cachedTasks(client)?.[0]?.title).toBe("Newer");
  await rename("Refused");
  expect(call).toHaveBeenCalledTimes(3);
});

test("a refused save takes back only its own change, not what was done after it", async () => {
  const saves = [1, 2, 3].map(() => Promise.withResolvers<unknown>());
  const call = mock();
  for (const { promise } of saves) {
    call.mockReturnValueOnce(promise);
  }
  const client = await setup(call);
  const [eggs, yolk, tea, bread] = ["Eggs", "Yolk", "Tea", "Bread"].map(
    (title) => ({
      ...task,
      id: uuidv7(),
      status: "todo",
      tags: [],
      title,
    })
  );
  client.setQueryData(
    TASKS_QUERY_KEY,
    listOf([eggs, { ...yolk, parentTaskId: eggs?.id }, tea, bread])
  );
  const shown = () =>
    cachedTasks(client)?.map(({ status, title }) => `${title} ${status}`);
  await act(() => {
    mutations.deleteTask.mutate({ id: eggs?.id ?? "", scope: "this" });
  });
  await act(() => tick(bread?.id ?? ""));
  await act(() => {
    mutations.createTask.mutate({ title: "Milk" });
  });
  expect(shown()).toEqual(["Milk todo", "Tea todo", "Bread done"]);
  const refuse = (index: number) =>
    act(() => saves[index]?.reject(new ORPCError("INTERNAL_SERVER_ERROR")));
  await refuse(0);
  const restored = ["Milk todo", "Eggs todo", "Yolk todo", "Tea todo"];
  expect(shown()).toEqual([...restored, "Bread done"]);
  await refuse(1);
  expect(shown()).toEqual([...restored, "Bread todo"]);
  expect(client.getQueryData<TaskList>(TASKS_QUERY_KEY)?.repeats.taken).toEqual(
    []
  );
});

test("a refused save leaves the order subtasks were dragged into since, and a refused drag puts back the order before it", async () => {
  const saves = [1, 2].map(() => Promise.withResolvers<unknown>());
  const call = mock();
  for (const { promise } of saves) {
    call.mockReturnValueOnce(promise);
  }
  const client = await setup(call);
  const steps = ["a", "b", "c"].map((id) => ({
    ...task,
    id,
    parentTaskId: taskId,
    status: "todo",
    title: id,
  }));
  client.setQueryData(
    TASKS_QUERY_KEY,
    listOf([{ ...task, title: "" }, ...steps])
  );
  const shown = () =>
    cachedTasks(client)
      ?.slice(1)
      .map(({ id, status }) => `${id} ${status}`);
  await act(() => tick("a"));
  await act(() => {
    mutations.reorderSubtasks.mutate({
      parentTaskId: taskId,
      subtaskIds: ["a", "c", "b"],
    });
  });
  expect(shown()).toEqual(["a done", "c todo", "b todo"]);
  const refuse = (index: number) =>
    act(() => saves[index]?.reject(new ORPCError("INTERNAL_SERVER_ERROR")));
  await refuse(0);
  expect(shown()).toEqual(["a todo", "c todo", "b todo"]);
  await refuse(1);
  expect(shown()).toEqual(["a todo", "b todo", "c todo"]);
});

test("a list read with no observer cannot mark a pre-save answer fresh", async () => {
  const mark = Promise.withResolvers<void>();
  const list = Promise.withResolvers<unknown>();
  const client = await setup(mock(() => mark.promise));
  const block = { ...slot, id: uuidv7(), done: false };
  const before = listOf([{ ...task, blocks: [block] }]);
  client.setQueryData(TASKS_QUERY_KEY, before);
  await act(() => {
    writes.updateBlock.mutate({
      taskId,
      blockId: block.id,
      block: { done: true },
    });
  });
  const read = client.query({
    queryKey: TASKS_QUERY_KEY,
    queryFn: () => list.promise,
  });
  await act(() => mark.resolve());
  list.resolve(before);
  await read;
  expect(client.getQueryState(TASKS_QUERY_KEY)?.isInvalidated).toBe(true);
  expect(cachedTasks(client)?.[0]?.blocks[0]?.done).toBe(true);
});

const repeat = {
  ...task,
  createdAt: task.updatedAt,
  seriesMasterId: uuidv7(),
  status: "todo",
};
const daily = {
  ...repeat,
  id: uuidv7(),
  recurrence: { freq: "DAILY", interval: 1 },
  startDate: todayPlainDate().subtract({ years: 3 }),
};
/** The daily task's day, by its ID. */
const dailyOn = (date: Temporal.PlainDate) => dayId(daily.seriesMasterId, date);
/** Answers with `tasks` and the daily task. Other calls stay on their way. */
const answers = (tasks: unknown[], others: Record<string, unknown> = {}) =>
  mock(
    async (path: string[]) =>
      ({ list: listOf(tasks, [daily]), ...others })[path.at(-1) ?? ""] ??
      new Promise(mock())
  );
const tick = (id: string) =>
  mutations.updateTask.mutate({ id, scope: "this", task: { status: "done" } });

test("a calendar far from today changes its repeating tasks at once, keeps that through a refresh, and brings back one that wasn't deleted", async () => {
  const date = todayPlainDate().subtract({ years: 2 });
  const ticked = dailyOn(date);
  const deleted = dailyOn(date.add({ days: 1 }));
  const left = dailyOn(date.add({ days: 2 }));
  const near = { ...repeat, id: "near", startDate: todayPlainDate() };
  const failed = Promise.withResolvers<unknown>();
  const call = answers([near], { delete: failed.promise, update: [] });
  const client = await setup(call, mock(), <Calendar />, date);
  const shown = () => [ticked, deleted, left].map((id) => statuses[id]);
  expect(shown()).toEqual(["todo", "todo", "todo"]);
  // Overdue reads this list.
  expect(cachedTasks(client)?.map(({ id }) => id)).toEqual(["near"]);

  await act(() => {
    tick(ticked);
    mutations.deleteTask.mutate({ id: deleted, scope: "this" });
  });
  expect(shown()).toEqual(["done", undefined, "todo"]);
  await act(() => client.invalidateQueries({ queryKey: TASKS_QUERY_KEY }));
  expect(shown()).toEqual(["done", undefined, "todo"]);

  await act(() => failed.reject(new ORPCError("NOT_FOUND")));
  expect(shown()).toEqual(["done", "todo", "todo"]);
});

test("a calendar far from today keeps subtasks under their task, as the list does", async () => {
  const report = { ...repeat, seriesMasterId: null };
  const steps = ["outline", "draft"].map((id, index) => ({
    ...report,
    createdAt: report.createdAt.add({ hours: index + 1 }),
    id,
    parentTaskId: taskId,
  }));
  const date = todayPlainDate().add({ years: 1 });
  await setup(answers([report, ...steps]), mock(), <Calendar />, date);
  expect(Object.keys(statuses).slice(0, 3)).toEqual([
    taskId,
    "outline",
    "draft",
  ]);
});

test("paging shows repeating tasks at once, without a read, and keeps a tick that is still saving", async () => {
  const date = todayPlainDate().add({ years: 1 });
  const later = date.add({ years: 1 });
  const call = answers([]);
  await setup(call, mock(), <Calendar />, date);
  await act(() => tick(dailyOn(date)));
  call.mockClear();
  await act(() => goTo(later));
  expect(statuses[dailyOn(later)]).toBe("todo");
  await act(() => goTo(date));
  expect(statuses[dailyOn(date)]).toBe("done");
  expect(call).not.toHaveBeenCalled();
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
  await setup(answers([late]), mock(), <Calendar />, date);
  expect(sections.plannedTasks.map(({ id }) => id)).toEqual([dailyOn(date)]);
  expect(sections.doneTasks.map(({ id }) => id)).toEqual(["late"]);
});

test("a change to one task doesn't work out again where the others go", async () => {
  const due = mock(() => null);
  const open = { ...repeat, startDate: todayPlainDate(), startTime: null };
  const other = Object.defineProperty({ ...open, id: "other" }, "dueDate", {
    get: due,
  });
  const list = [other, { ...open, id: "ticked" }];
  await setup(answers(list), mock(), <Calendar />);
  const unplanned = () => sections.unplannedTasks.map(({ id }) => id);
  expect(unplanned()).toEqual(["other", "ticked"]);
  due.mockClear();
  await act(async () => tick("ticked"));
  expect(unplanned()).toEqual(["other"]);
  expect(due).not.toHaveBeenCalled();
});
