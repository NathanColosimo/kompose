import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task, TaskChanges } from "@kompose/api/routers/task/contract";
import { createORPCClient, ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { Temporal } from "temporal-polyfill";
import { TAGS_QUERY_KEY } from "./atoms/tags";
import { TASKS_QUERY_KEY } from "./atoms/tasks";
import { undoLastAtom } from "./atoms/undo";
import { stateConfigAtom } from "./config";
import { useTaskMutations } from "./hooks/use-tasks";
import type { UndoNotice } from "./undo";
import { describeAction } from "./undo";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

const LONG_AGO = Temporal.Instant.from("2026-11-02T09:00:00Z");
const day = (date: string) => Temporal.PlainDate.from(date);
const trip: Task = {
  completedAt: null,
  createdAt: LONG_AGO,
  description: null,
  dueDate: null,
  durationMinutes: 30,
  id: "trip",
  isException: false,
  links: [],
  parentTaskId: null,
  recurrence: null,
  seriesMasterId: null,
  startDate: day("2026-12-01"),
  startTime: null,
  status: "todo",
  subtaskPosition: 0,
  tags: [],
  title: "Trip",
  updatedAt: LONG_AGO,
  userId: "user",
};
const pack: Task = {
  ...trip,
  createdAt: LONG_AGO.subtract({ hours: 1 }),
  id: "pack",
  parentTaskId: "trip",
  title: "Pack",
};
const packed: Task = {
  ...pack,
  completedAt: LONG_AGO,
  createdAt: LONG_AGO.subtract({ hours: 2 }),
  id: "book",
  status: "done",
  title: "Book",
};

const taxes: Task = {
  ...trip,
  id: "taxes",
  startDate: day("2026-12-02"),
  title: "Taxes",
};

let renderer: ReactTestRenderer | undefined;
let client: QueryClient;
let store: ReturnType<typeof createStore>;
let add: ReturnType<typeof useTaskMutations>["createTask"]["mutate"];
let update: ReturnType<typeof useTaskMutations>["updateTask"]["mutate"];
let remove: ReturnType<typeof useTaskMutations>["deleteTask"]["mutate"];
let notice: UndoNotice | null;
let errors: string[];
let sent: { id: string; scope: string; task: TaskChanges }[];
/** Answers the server's saves from now on; by default at once. */
let answer: () => Promise<unknown>;
/** The task as an undo finds it on the server. */
let onServer: Task;

function Row() {
  const { createTask, deleteTask, updateTask } = useTaskMutations();
  add = createTask.mutate;
  remove = deleteTask.mutate;
  update = updateTask.mutate;
  return null;
}

beforeEach(async () => {
  notice = null;
  errors = [];
  sent = [];
  answer = () => Promise.resolve([]);
  client = new QueryClient();
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, [trip, pack, packed]);
  client.setQueryData(TAGS_QUERY_KEY, [{ id: "home", name: "Home" }]);
  store = createStore();
  store.set(stateConfigAtom, {
    notifyError: ({ message }) => errors.push(message),
    orpc: createORPCClient<AppRouterClient>({
      call(path, input) {
        if (path[1] === "get") {
          return Promise.resolve(onServer);
        }
        sent.push(input as (typeof sent)[number]);
        return answer();
      },
    }),
    undoNotice: {
      hide: (hidden) => {
        notice = notice === hidden ? null : notice;
      },
      show: (shown) => {
        notice = shown;
      },
    },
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
});
afterEach(async () => {
  await act(() => renderer?.unmount());
});

const settle = (doIt: () => void) =>
  act(async () => {
    doIt();
    await new Promise((resolve) => setTimeout(resolve, 1));
  });
const list = () => client.getQueryData<Task[]>(TASKS_QUERY_KEY);
const finishAll = () =>
  update({
    completeOpenSubtasks: true,
    id: "trip",
    offersUndo: true,
    scope: "this",
    task: { status: "done" },
  });
const move = (startDate: Temporal.PlainDate | null) =>
  update({
    id: "trip",
    moveSubtasksInside: true,
    offersUndo: true,
    scope: "this",
    task: { startDate },
  });
const undoLast = () => store.set(undoLastAtom);
const picked = [trip, pack, packed, taxes];
/** Does the same to three tasks picked in a list. */
const changeThree = (task: TaskChanges) => {
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, picked);
  for (const id of ["pack", "trip", "taxes"]) {
    update({
      id,
      moveSubtasksInside: true,
      offersUndo: "picked",
      scope: "this",
      task,
    });
  }
};

test("undo puts back a task and only the subtasks finished with it, times and all", async () => {
  await settle(finishAll);
  expect(notice).toMatchObject({
    detail: "And its subtask",
    message: "Completed “Trip”",
  });
  await settle(() => notice?.undo?.());
  expect(list()).toEqual([trip, pack, packed]);
  const task = { completedAt: null, status: "todo", updatedAt: LONG_AGO };
  expect(sent.slice(1)).toMatchObject([
    { id: "trip", task },
    { id: "pack", task },
  ]);
  expect(notice).toEqual({ message: "Undone: Completed “Trip”" });
});

test("undoing a Done leaves what was edited in the same save", async () => {
  await settle(() =>
    update({
      completeOpenSubtasks: true,
      id: "trip",
      moveSubtasksInside: true,
      offersUndo: true,
      scope: "this",
      task: { startDate: day("2026-12-24"), status: "done", title: "Rome" },
    })
  );
  // The one that was done already only moved.
  expect(notice).toMatchObject({
    detail: "And its subtask",
    message: "Completed “Rome”",
  });
  await settle(undoLast);
  const moved = { startDate: day("2026-12-24") };
  expect(list()).toMatchObject([
    { ...trip, ...moved, title: "Rome" },
    { ...pack, ...moved },
    { ...moved, status: "done" },
  ]);
  expect(errors).toEqual([]);
});

/** As an editor saves it. */
const saveEdits = (task: TaskChanges, scope: "following" | "this" = "this") =>
  update({
    failureMessage: "Couldn't save “Trip”",
    id: "trip",
    isUndoQuiet: true,
    offersUndo: true,
    scope,
    task,
  });
test("what an editor saved is undone without a notice before it, unless it moved the task", async () => {
  const edits = {
    description: "Two seats",
    links: [
      {
        fetchedAt: "2026-12-01T09:00:00Z",
        provider: "unknown" as const,
        url: "https://maps.example/trip",
      },
    ],
    tagIds: ["home"],
    title: "Voyage",
  };
  await settle(() => saveEdits(edits));
  expect(notice).toBeNull();
  const [saved = expect.unreachable()] = list() ?? [];
  // The server sends a link's fields in its own order.
  const links = saved.links.map(({ url, ...link }) => ({ ...link, url }));
  onServer = { ...saved, links };
  await settle(undoLast);
  expect(list()).toEqual([trip, pack, packed]);
  expect(notice?.message).toBe("Undone: Edited “Voyage”");
  // Nothing else: another device can have changed the rest.
  expect(Object.keys(sent[1]?.task ?? {}).sort()).toEqual([
    ...Object.keys(edits),
    "updatedAt",
  ]);

  await settle(() => saveEdits({ title: "Voyage" }));
  onServer = { ...trip, title: "Voyage" };
  await settle(undoLast);
  expect(notice?.message).toBe("Undone: Renamed “Trip” to “Voyage”");

  await settle(() => saveEdits({ startDate: null, title: "Voyage" }));
  expect(notice?.message).toBe("Saved “Voyage” to the Inbox");
  onServer = { ...trip, startDate: null, title: "Voyage" };
  await settle(() => notice?.undo?.());
  expect(list()).toEqual([trip, pack, packed]);
});

test("an undo that waited for a connection leaves what another device wrote since", async () => {
  await settle(() => saveEdits({ description: "Two seats" }));
  onServer = { ...trip, description: "Two seats, by the window" };
  await settle(undoLast);
  expect(sent).toHaveLength(1);
  expect(list()?.[0]?.description).toBe("Two seats");
  expect(notice).toEqual({
    detail: "It has changed since, so it stays as it is.",
    message: "Couldn't undo: Edited “Trip”",
  });
});

test("a Done saved with edits is undone first, then the edits", async () => {
  await settle(() => saveEdits({ status: "done", title: "Voyage" }));
  expect(notice?.message).toBe("Completed “Voyage”");
  await settle(undoLast);
  expect(list()?.[0]).toMatchObject({ status: "todo", title: "Voyage" });
  onServer = { ...trip, title: "Voyage" };
  await settle(undoLast);
  expect(list()).toEqual([trip, pack, packed]);
});

test("undo says once that a save with a repeat or for the days after stays, then takes back the one before", async () => {
  const recurrence = { freq: "DAILY", interval: 1 } as const;
  await settle(() => move(day("2026-12-20")));
  await settle(() => saveEdits({ title: "Rome" }, "following"));
  await settle(() => saveEdits({ recurrence, title: "Voyage" }));
  // Neither leaves anything to undo: nothing new, and one that failed.
  await settle(() => saveEdits({ title: list()?.[0]?.title }));
  answer = () => Promise.reject(new Error("offline"));
  await settle(() => saveEdits({ title: "Milan" }));
  await settle(() => saveEdits({ recurrence, title: "Milan" }));
  answer = () => Promise.resolve([]);
  sent = [];

  await settle(undoLast);
  expect(notice?.message).toBe("Saving “Voyage” can't be undone");
  expect(notice?.undo).toBeUndefined();
  await settle(undoLast);
  expect(notice?.message).toBe("Saving “Rome” can't be undone");
  expect(sent).toEqual([]);
  await settle(undoLast);
  expect(list()?.[0]?.startDate).toEqual(trip.startDate);
});

test("a Done saved for this and following days is undone for this one", async () => {
  await settle(() =>
    update({
      id: "trip",
      offersUndo: true,
      scope: "following",
      task: { durationMinutes: 90, status: "done" },
    })
  );
  expect(notice?.message).toBe("Completed “Trip”");
  await settle(undoLast);
  expect(sent.at(-1)).toMatchObject({
    id: "trip",
    scope: "this",
    task: { completedAt: null, status: "todo" },
  });
  expect(list()?.[0]).toEqual(trip);
  await settle(undoLast);
  expect(notice?.message).toBe("Saving “Trip” can't be undone");
});

test("a Done saved with another repeat offers no Undo", async () => {
  await settle(() =>
    update({
      id: "trip",
      offersUndo: true,
      scope: "following",
      task: { recurrence: { freq: "DAILY", interval: 2 }, status: "done" },
    })
  );
  expect(list()?.[0]?.status).toBe("done");
  expect(notice).toBeNull();
  await settle(undoLast);
  expect(sent).toHaveLength(1);
});

test("each undo takes back the one before it, and nothing is left after the first", async () => {
  await settle(() => move(day("2026-12-20")));
  await settle(() => move(null));
  await settle(undoLast);
  expect(list()?.map(({ startDate }) => startDate?.toString())).toEqual([
    "2026-12-20",
    "2026-12-20",
    "2026-12-20",
  ]);
  await settle(undoLast);
  await settle(undoLast);
  expect(list()).toEqual([trip, pack, packed]);
});

test("an undo pressed before the action is saved shows at once, and is sent after it", async () => {
  const saving = Promise.withResolvers<unknown>();
  answer = () => saving.promise;
  await settle(finishAll);
  await settle(undoLast);
  expect(list()).toEqual([trip, pack, packed]);
  expect(sent).toHaveLength(1);
  await settle(() => saving.resolve([]));
  expect(sent.map(({ id }) => id)).toEqual(["trip", "trip", "pack"]);
});

test("an action that wasn't saved has nothing to undo", async () => {
  answer = () => Promise.reject(new Error("offline"));
  await settle(finishAll);
  expect(notice).toBeNull();
  await settle(undoLast);
  expect(sent).toHaveLength(1);
});

test("an undo that wasn't saved can be pressed again", async () => {
  await settle(finishAll);
  answer = () => Promise.reject(new Error("offline"));
  await settle(undoLast);
  expect(list()?.map(({ status }) => status)).toEqual(["done", "done", "done"]);
  expect(notice).toMatchObject({
    detail: "offline",
    message: "Couldn't undo: Completed “Trip”",
  });
  expect(errors).toEqual([]);
  answer = () => Promise.resolve([]);
  await settle(undoLast);
  expect(list()).toEqual([trip, pack, packed]);
});

test("when an undo isn't saved for one of the tasks, that one can be undone again", async () => {
  await settle(finishAll);
  answer = () =>
    sent.at(-1)?.id === "pack"
      ? Promise.reject(new Error("offline"))
      : Promise.resolve([]);
  await settle(undoLast);
  expect(list()?.map(({ status }) => status)).toEqual(["todo", "done", "done"]);
  expect(notice?.message).toBe("Couldn't undo: Completed “Pack”");
  answer = () => Promise.resolve([]);
  await settle(undoLast);
  expect(list()).toEqual([trip, pack, packed]);
});

test("an undo the server refuses doesn't stand before the older ones", async () => {
  await settle(() => move(day("2026-12-20")));
  await settle(finishAll);
  answer = () =>
    Promise.reject(
      Object.assign(new ORPCError("NOT_FOUND"), { defined: true })
    );
  await settle(undoLast);
  // Of the two refused, the last.
  expect(notice).toEqual({
    detail: "Not Found",
    message: "Couldn't undo: Completed “Pack”",
  });
  answer = () => Promise.resolve([]);
  await settle(undoLast);
  expect(sent.at(-1)?.task).toMatchObject({ startDate: trip.startDate });
});

test("neither a tick nor its undo saved leaves nothing to undo", async () => {
  const saved = Promise.withResolvers<unknown>();
  answer = () => saved.promise;
  await settle(finishAll);
  await settle(undoLast);
  await settle(() => saved.reject(new Error("offline")));
  expect(list()).toEqual([trip, pack, packed]);
  expect(notice?.undo).toBeUndefined();
});

test("a task stays where it is when its old day would move a subtask planned since", async () => {
  await settle(() => move(day("2026-11-20")));
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, (tasks) =>
    tasks?.map((task) =>
      task.id === "pack" ? { ...task, startDate: day("2026-11-25") } : task
    )
  );
  await settle(undoLast);
  expect(sent).toHaveLength(1);
  expect(errors).toEqual(["“Trip” has changed since, so it stays as it is."]);
});

test("several updates with one ID are one step", async () => {
  await settle(() => changeThree({ startDate: day("2026-12-20") }));
  expect(notice).toMatchObject({
    // “Pack” was picked too, and “Book” went with “Trip”.
    detail: "And their 2 subtasks",
    message: expect.stringContaining("Moved 2 tasks to "),
  });
  await settle(undoLast);
  expect(list()).toEqual(picked);
  expect(sent).toHaveLength(3 + 4);
  await settle(undoLast);
  expect(sent).toHaveLength(3 + 4);
});

test("one of several that isn't saved leaves the step", async () => {
  answer = () =>
    sent.at(-1)?.id === "taxes"
      ? Promise.reject(new Error("offline"))
      : Promise.resolve([]);
  await settle(() => changeThree({ tagIds: ["home"] }));
  expect(notice?.message).toBe("Added “Home” to “Trip”");
  await settle(undoLast);
  expect(list()).toEqual(picked);
  expect(errors).toEqual(["offline"]);
});

test("one of several that fails after something else was done leaves that the next to be undone", async () => {
  const saved = Promise.withResolvers<unknown>();
  answer = () =>
    sent.at(-1)?.id === "trip" ? saved.promise : Promise.resolve([]);
  await settle(() => changeThree({ tagIds: ["home"] }));
  await settle(() =>
    update({
      id: "taxes",
      offersUndo: true,
      scope: "this",
      task: { status: "done" },
    })
  );
  await settle(() => saved.reject(new Error("offline")));
  expect(notice?.message).toBe("Completed “Taxes”");
  await settle(undoLast);
  expect(list()?.at(-1)?.tags).toHaveLength(1);
  await settle(undoLast);
  expect(list()).toEqual(picked);
});

test("undo restores a deleted task with its subtasks, once it's deleted", async () => {
  const deleting = Promise.withResolvers<unknown>();
  answer = () => deleting.promise;
  await settle(() => remove({ id: "trip", offersUndo: true, scope: "this" }));
  expect(list()).toEqual([]);
  expect(notice).toMatchObject({
    detail: "And its 2 subtasks",
    message: "Deleted “Trip”",
  });
  await settle(undoLast);
  expect(list()).toEqual([trip, pack, packed]);
  expect(sent).toHaveLength(1);
  answer = () => Promise.reject(new Error("offline"));
  await settle(() => deleting.resolve(null));
  expect(sent).toHaveLength(2);
  expect(list()).toEqual([]);
  expect(notice?.message).toBe("Couldn't undo: Deleted “Trip”");
  expect(errors).toEqual([]);

  answer = () => Promise.resolve(null);
  await settle(undoLast);
  expect(sent.at(-1)).toMatchObject({ tasks: [trip, pack, packed] });
  expect(list()).toEqual([trip, pack, packed]);
});

test("a restore sent for a task that's still there never shows it twice", async () => {
  const deleting = Promise.withResolvers<unknown>();
  const restoring = Promise.withResolvers<unknown>();
  answer = () => deleting.promise;
  await settle(() => remove({ id: "trip", offersUndo: true, scope: "this" }));
  await settle(undoLast);
  answer = () => restoring.promise;
  await settle(() => deleting.reject(new Error("offline")));
  expect(list()).toEqual([trip, pack, packed]);
  // Neither was saved, so nothing is left to undo.
  await settle(() => restoring.reject(new Error("offline")));
  expect(list()).toEqual([trip, pack, packed]);
  expect(notice?.undo).toBeUndefined();
});

test("a deleted subtask comes back inside its parent's new dates", async () => {
  await settle(() => remove({ id: "pack", offersUndo: true, scope: "this" }));
  await settle(() =>
    update({
      id: "trip",
      scope: "this",
      task: { startDate: day("2026-12-15") },
    })
  );
  await settle(undoLast);
  const back = { ...pack, startDate: day("2026-12-15") };
  expect(sent.at(-1)).toMatchObject({ tasks: [back] });
  expect(list()).toContainEqual(back);
});

test("a deleted day of a series comes back, unless the series is another since", async () => {
  const days = ["2026-12-20", "2026-12-21", "2026-12-22"].map((date) => ({
    ...trip,
    id: date,
    seriesMasterId: "2026-12-20",
    startDate: day(date),
  }));
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, days);
  const removeSecond = () =>
    remove({ id: "2026-12-21", offersUndo: true, scope: "this" });
  await settle(removeSecond);
  expect(notice).toMatchObject({
    detail: "Only this occurrence",
    message: "Deleted “Trip”",
  });
  // Another day is ticked meanwhile.
  await settle(() =>
    update({ id: "2026-12-22", scope: "this", task: { status: "done" } })
  );
  await settle(undoLast);
  expect(sent.at(-1)).toMatchObject({ tasks: [days[1]] });
  expect(list()).toHaveLength(3);

  await settle(removeSecond);
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, (tasks) =>
    tasks?.map((task) => ({ ...task, title: "Tour" }))
  );
  await settle(undoLast);
  expect(list()).toHaveLength(2);
  expect(errors).toEqual(["“Trip” has changed since, so it stays as it is."]);

  await settle(() =>
    remove({ id: "2026-12-20", offersUndo: true, scope: "following" })
  );
  expect(list()).toEqual([]);
  sent = [];
  await settle(undoLast);
  expect(notice?.message).toBe("Deleting “Tour” can't be undone");
  expect(sent).toEqual([]);
});

test("undo deletes a task just added, once the server has it", async () => {
  const made = Promise.withResolvers<Task[]>();
  answer = () => made.promise;
  await settle(() => add({ id: "taxes", title: "Taxes" }));
  expect(notice).toBeNull();
  expect(list()?.[0]?.title).toBe("Taxes");
  // Only if that's the latest, as the command bar asks for.
  await settle(() => store.set(undoLastAtom, "trip"));
  expect(list()).toHaveLength(4);
  await settle(() => store.set(undoLastAtom, "taxes"));
  expect(notice).toEqual({ message: "Undone: Added “Taxes”" });
  expect(list()).toEqual([trip, pack, packed]);
  expect(sent).toHaveLength(1);
  await settle(() => made.resolve([taxes]));
  expect(sent[1]).toEqual({ id: "taxes", scope: "this" } as never);
  expect(list()).toEqual([trip, pack, packed]);
});

test.each([
  ["changed on another device", [{ ...taxes, title: "Taxes 2026" }]],
  ["given a subtask", [taxes, { ...pack, id: "form", parentTaskId: "taxes" }]],
])("undo leaves an added task that was %s", async (_, since) => {
  answer = () => Promise.resolve([taxes]);
  await settle(() => add({ id: "taxes", title: "Taxes" }));
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, [...since, trip]);
  await settle(undoLast);
  expect(errors).toEqual(["“Taxes” has changed since, so it stays as it is."]);
  expect(list()).toHaveLength(since.length + 1);
  expect(sent).toHaveLength(1);
});

test("undo deletes every day of an added series, unless one has changed", async () => {
  const recurrence = { freq: "DAILY", interval: 1 } as const;
  const days = ["2026-12-20", "2026-12-21"].map((date) => ({
    ...taxes,
    id: date,
    seriesMasterId: "2026-12-20",
    startDate: day(date),
  }));
  answer = () => Promise.resolve(days);
  const addDays = () =>
    settle(() => add({ id: "2026-12-20", recurrence, title: "Taxes" }));
  await addDays();
  expect(list()).toHaveLength(5);
  await settle(undoLast);
  expect(sent[1]).toEqual({ id: "2026-12-20", scope: "following" } as never);
  expect(list()).toEqual([trip, pack, packed]);

  await addDays();
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, (tasks) =>
    tasks?.map((task) =>
      task.id === "2026-12-21" ? { ...task, title: "Tax return" } : task
    )
  );
  await settle(undoLast);
  expect(errors).toHaveLength(1);
  expect(list()).toHaveLength(5);
});

test("an add that failed, or was deleted since, leaves the step before it", async () => {
  await settle(() => move(day("2026-12-20")));
  answer = () => Promise.reject(new Error("offline"));
  await settle(() => add({ id: "rent", title: "Rent" }));
  answer = () => Promise.resolve([taxes]);
  await settle(() => add({ id: "taxes", title: "Taxes" }));
  await settle(() => remove({ id: "taxes", scope: "this" }));
  await settle(undoLast);
  expect(list()?.[0]?.startDate).toEqual(trip.startDate);
});

test("a task moved again elsewhere stays there", async () => {
  await settle(() => move(day("2026-12-20")));
  client.setQueryData<Task[]>(TASKS_QUERY_KEY, (tasks) =>
    tasks?.map((task) => ({ ...task, startDate: day("2026-12-24") }))
  );
  await settle(undoLast);
  expect(sent).toHaveLength(1);
  expect(errors).toEqual([
    "“Trip” and 2 more have changed since, so they stay as they are.",
  ]);
});

test("the notice says where a task went, and why an overdue one is still in Today", () => {
  const today = day("2026-12-22");
  const say = (after: Partial<Task>, before: Partial<Task> = {}) => {
    const { detail, message } = describeAction(
      [
        {
          after: { ...trip, ...before, ...after },
          before: { ...trip, ...before },
        },
      ],
      today
    );
    return detail ? `${message} / ${detail}` : message;
  };
  expect(say({ startDate: today.add({ days: 1 }) })).toBe(
    "Moved “Trip” to tomorrow"
  );
  expect(
    say(
      { startDate: today.add({ days: 1 }) },
      { dueDate: today.subtract({ days: 2 }) }
    )
  ).toBe("Moved “Trip” to tomorrow / Still in Today: it was due Sun, Dec 20");
  expect(say({ startDate: null })).toBe("Moved “Trip” to the Inbox");
  expect(
    say({ startDate: null }, { title: "Pack for the long trip to Denver" })
  ).toBe("Moved “Pack for the long trip to Den…” to the Inbox");
  expect(
    say({
      startDate: day("2026-12-26"),
      startTime: Temporal.PlainTime.from("15:00"),
    }).replaceAll("\u202f", " ")
  ).toBe("Moved “Trip” to Sat, Dec 26 at 3:00 PM");
  // A finished one isn't there for its due date.
  expect(
    say(
      { startDate: today.add({ days: 1 }) },
      { dueDate: today.subtract({ days: 2 }), status: "done" }
    )
  ).toBe("Moved “Trip” to tomorrow");
  expect(say({ durationMinutes: 90 })).toBe("Made “Trip” 1h 30m long");
  // By its top edge.
  expect(
    say(
      { durationMinutes: 90, startTime: Temporal.PlainTime.from("14:00") },
      { durationMinutes: 30, startTime: Temporal.PlainTime.from("15:00") }
    )
  ).toBe("Made “Trip” 1h 30m long");
  expect(say({ status: "todo" }, { status: "done" })).toBe(
    "Marked “Trip” as not done"
  );
});
