import { afterAll, afterEach, expect, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type {
  CreateTaskInput,
  DeleteScope,
  Task,
} from "@kompose/api/routers/task/contract";
import {
  november,
  series,
  single,
  twiceAWeek,
  withTasks,
} from "@kompose/api/routers/task/in-memory";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { stateConfigAtom } from "../config";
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

let app: ReturnType<typeof useTaskMutations>;
function Editor() {
  app = useTaskMutations();
  return null;
}

/** What the app shows before the server answers, and what it sent there. */
async function show(before: Task[], change: () => void) {
  const sent: { input?: unknown; name?: string } = {};
  const client = new QueryClient();
  client.setQueryData(TASKS_QUERY_KEY, before);
  client.setQueryData(TAGS_QUERY_KEY, [{ id: "home" }, { id: "work" }]);
  const store = createStore();
  store.set(queryClientAtom, client);
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: ([, name], input) => {
        Object.assign(sent, { input, name });
        return new Promise(() => undefined);
      },
    }),
  });
  await act(() => {
    renderer = create(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <Editor />
        </QueryClientProvider>
      </Provider>
    );
  });
  await act(change);
  return { sent, shown: client.getQueryData<Task[]>(TASKS_QUERY_KEY) ?? [] };
}

/** What the server makes of that, as its router hands it on. */
const save = (
  before: Task[],
  { input, name }: Awaited<ReturnType<typeof show>>["sent"]
) =>
  withTasks(before, (service) => {
    if (name === "create") {
      const task = input as CreateTaskInput;
      return service.createTask("user", { ...task, userId: "user" });
    }
    if (name === "delete") {
      const { id, scope } = input as { id: string; scope: DeleteScope };
      return service.deleteTask("user", id, scope);
    }
    const { id, scope, task, ...options } = input as TaskUpdateVariables;
    return service.updateTask("user", id, task, scope, options);
  });

/** Without what only the server knows, in one order. */
const plain = (tasks: Awaited<ReturnType<typeof withTasks>>) =>
  tasks
    .map(({ createdAt: _createdAt, updatedAt: _updatedAt, ...task }) => ({
      ...task,
      completedAt: task.completedAt !== null,
      dueDate: String(task.dueDate),
      startDate: String(task.startDate),
      startTime: String(task.startTime),
      tags: task.tags.map(({ id }) => id),
      userId: "user",
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

const add = (task: Partial<CreateTaskInput>) => () =>
  app.createTask.mutate({ id: uuidv7(), title: "New", ...task });
const edit =
  (scope: TaskUpdateVariables["scope"]) =>
  (id: string, task: TaskUpdateVariables["task"]) =>
  () =>
    app.updateTaskOrAsk({ id, scope, task });
const following = edit("following");
const only = edit("this");
const remove = (id: string, scope: DeleteScope) => () =>
  app.deleteTask.mutate({ id, scope });

/** A Tuesday to a Thursday. */
const dates = { dueDate: november(12), startDate: november(10) };
const recurrence = twiceAWeek;
const ended = { ...twiceAWeek, until: "2026-11-01" };
const lastOfMonth = {
  byMonthDay: 31,
  count: 3,
  freq: "MONTHLY",
  interval: 1,
} as const;
const morning = Temporal.PlainTime.from("08:15");
const firstGone = series.slice(1);
const undated = series.map((day) =>
  day.id === "second" ? { ...day, startDate: null } : day
);
const done = {
  ...single,
  completedAt: single.updatedAt,
  status: "done",
} as const;

test.each<[what: string, change: () => void, before?: typeof series]>([
  ["a new task", add({})],
  ["a new done one", add({ ...dates, status: "done", tagIds: ["work"] })],
  ["a new repeat", add({ ...dates, recurrence, tagIds: ["work"] })],
  ["a new repeat, done", add({ ...dates, recurrence, status: "done" })],
  [
    "a new repeat, overdue",
    add({ ...dates, dueDate: november(9), recurrence }),
  ],
  ["a new repeat with no day left", add({ ...dates, recurrence: ended })],
  [
    "a new monthly repeat",
    add({ ...dates, recurrence: lastOfMonth, startTime: morning }),
  ],

  ["words", following("second", { description: "Notes", title: "After" })],
  [
    "a tick with words",
    following("second", { status: "done", title: "After" }),
  ],
  [
    "an untick with words",
    following("fourth", { status: "todo", title: "After" }),
  ],
  ["a later day", following("second", { startDate: november(14) })],
  [
    "both dates",
    following("second", { dueDate: november(16), startDate: november(9) }),
  ],
  ["no day", following("second", { startDate: null })],
  ["cleared fields", following("second", { dueDate: null, startTime: null })],
  ["an earlier time", following("second", { startTime: morning })],
  ["tags", following("second", { tagIds: ["work"] })],
  [
    "the repeat it has",
    following("second", { recurrence: series[0]?.recurrence, title: "After" }),
  ],

  ["no repeat", following("second", { recurrence: null, title: "Once" })],
  [
    "no repeat on the first day",
    following("first", { recurrence: null, status: "done" }),
  ],
  [
    "another repeat",
    following("second", { dueDate: null, recurrence, title: "After" }),
  ],
  [
    "another repeat, with tags",
    following("second", { recurrence, tagIds: ["work"] }),
  ],
  [
    "another repeat from a later day",
    following("second", { recurrence, startDate: november(16) }),
  ],
  [
    "another repeat with no day left",
    following("second", { recurrence: ended }),
  ],
  [
    "another repeat on the first day, moved and ticked",
    following("first", { recurrence, startDate: november(12), status: "done" }),
  ],
  ["another repeat on a done day", following("fourth", { recurrence })],
  [
    "another repeat of other days on a done day",
    following("fourth", { recurrence: lastOfMonth }),
  ],
  [
    "another repeat on a day unticked with it",
    following("fourth", { recurrence, status: "todo" }),
  ],
  [
    "no repeat, with the first day gone",
    following("second", { recurrence: null, title: "After" }),
    firstGone,
  ],
  [
    "another repeat, with the first day gone",
    following("second", { recurrence }),
    firstGone,
  ],
  [
    "words on a day with no date",
    following("second", { title: "After" }),
    undated,
  ],
  [
    "another repeat on a day with no date",
    following("second", { recurrence, startDate: november(12) }),
    undated,
  ],

  [
    "a first repeat",
    only("first", { description: null, recurrence }),
    [single],
  ],
  [
    "a first repeat from after the due date",
    only("first", { recurrence, startDate: november(16) }),
    [single],
  ],
  [
    "a first repeat with another due date",
    only("first", { dueDate: november(20), recurrence }),
    [single],
  ],
  [
    "a first repeat, ticked",
    only("first", { recurrence: lastOfMonth, status: "done" }),
    [single],
  ],
  [
    "a first repeat, unticked",
    only("first", { recurrence: lastOfMonth, status: "todo" }),
    [done],
  ],
  [
    "a first repeat and a first date",
    only("first", { recurrence, startDate: november(10) }),
    [{ ...single, startDate: null }],
  ],

  [
    "a tick on only this day",
    only("second", { status: "done", title: "After" }),
  ],
  ["tags on only this day", only("second", { tagIds: ["work"] })],
  ["no repeat on only the first day", only("first", { recurrence: null })],

  ["only this day deleted", remove("second", "this")],
  ["this and following days deleted", remove("second", "following")],
  ["a day with no date deleted", remove("second", "following"), undated],
])(
  "The apps show %s as the server saves it",
  async (_what, change, before = series) => {
    const tasks = before.map((task) => ({
      ...task,
      tags: task.id === "first" ? [{ id: "home" }] : [],
    })) as Task[];
    const { sent, shown } = await show(tasks, change);
    expect(plain(shown)).toEqual(plain(await save(tasks, sent)));
  }
);
