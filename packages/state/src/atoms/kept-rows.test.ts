import { afterAll, beforeAll, expect, jest, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { createORPCClient } from "@orpc/client";
import { createStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import { stateConfigAtom } from "../config";
import { getTaskSections } from "../hooks/use-task-sections";
import { timezoneAtom, todayTickAtom } from "./current-date";
import {
  keptRowsAtom,
  listedNowAtom,
  listedTagsAtom,
  listedTasksAtom,
  listedTodayAtom,
  taskAtomFamily,
} from "./kept-rows";
import { tagsQueryAtom } from "./tags";
import { tasksQueryAtom } from "./tasks";

const today = Temporal.PlainDate.from("2026-11-06");

beforeAll(() => {
  jest.useFakeTimers({ now: new Date("2026-11-06T10:30:00Z") });
});
afterAll(() => {
  jest.useRealTimers();
});

/** A store that lists `tasks` as they are at each `load`. */
function openStore(tasks: Partial<Task>[]) {
  const store = createStore();
  store.set(timezoneAtom, "UTC");
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: () => Promise.resolve(tasks.map((task) => ({ ...task }))),
    }),
  });
  store.sub(listedNowAtom, () => undefined);
  store.sub(listedTasksAtom, () => undefined);
  const load = async () => {
    await store.get(tasksQueryAtom).refetch();
    jest.advanceTimersByTime(0);
  };
  return { load, store };
}

// Its editor is part of its row, and would close with the words in it.
test("a kept task stays planned when it ends and when it's ticked elsewhere", async () => {
  const dentist: Partial<Task> = {
    completedAt: null,
    dueDate: null,
    durationMinutes: 60,
    id: "dentist",
    startDate: today,
    startTime: Temporal.PlainTime.from("10:00"),
    status: "todo",
  };
  const { load, store } = openStore([dentist]);
  const sections = () =>
    Object.entries(
      getTaskSections(store.get(listedTasksAtom), {
        now: store.get(listedNowAtom),
        targetDate: today,
        timeZone: "UTC",
        today,
      })
    ).flatMap(([name, tasks]) => (tasks.length > 0 ? [name] : []));

  await load();
  const [task] = store.get(listedTasksAtom);
  store.set(keptRowsAtom, new Map(task && [[task.id, task]]));
  jest.setSystemTime(new Date("2026-11-06T11:30:00Z"));
  store.set(todayTickAtom, 1);
  expect(sections()).toEqual(["plannedTasks"]);

  dentist.status = "done";
  dentist.completedAt = Temporal.Now.instant();
  await load();
  expect(sections()).toEqual(["plannedTasks"]);

  store.set(keptRowsAtom, new Map());
  expect(sections()).toEqual(["doneTasks"]);
});

test("a kept task that's deleted elsewhere stays in its place, as it was last", async () => {
  const createdAt = Temporal.Now.instant();
  // The last three are days of a series, made at once.
  const tasks: Partial<Task>[] = ["new", "a", "dentist", "old"].map(
    (id, index) => ({
      createdAt: createdAt.subtract({ hours: Math.min(index, 1) }),
      id,
      title: id,
    })
  );
  const { load, store } = openStore(tasks);
  const listed = () => store.get(listedTasksAtom).map(({ id }) => id);
  const row = taskAtomFamily("dentist");
  store.sub(row, () => undefined);

  await load();
  const dentist = store.get(row);
  store.set(keptRowsAtom, new Map(dentist && [["dentist", dentist]]));
  tasks[2] = { ...tasks[2], title: "Dentist at 3" };
  await load();
  tasks.splice(2, 1);
  await load();
  expect(listed()).toEqual(["new", "a", "dentist", "old"]);
  expect(store.get(row)?.title).toBe("Dentist at 3");

  store.set(keptRowsAtom, new Map());
  expect(listed()).toEqual(["new", "a", "old"]);
});

test("while a row is kept, midnight and a deleted tag wait", async () => {
  const tags = [
    { id: "home", name: "Home" },
    { id: "work", name: "Work" },
  ];
  const { store } = openStore(tags);
  store.sub(listedTodayAtom, () => undefined);
  store.sub(listedTagsAtom, () => undefined);
  const load = async () => {
    await store.get(tagsQueryAtom).refetch();
    jest.advanceTimersByTime(0);
  };
  const listed = () => [
    store.get(listedTodayAtom).toString(),
    ...(store.get(listedTagsAtom) ?? []).map(({ name }) => name),
  ];

  jest.setSystemTime(new Date("2026-11-06T23:59:00Z"));
  store.set(todayTickAtom, 1);
  await load();
  store.set(keptRowsAtom, new Map([["dentist", {} as Task]]));
  jest.setSystemTime(new Date("2026-11-07T00:00:00Z"));
  store.set(todayTickAtom, 2);
  // Another device deletes Home, renames Work and adds Garden.
  tags.splice(
    0,
    2,
    { id: "garden", name: "Garden" },
    { id: "work", name: "Office" }
  );
  await load();
  expect(listed()).toEqual(["2026-11-06", "Garden", "Home", "Office"]);

  store.set(keptRowsAtom, new Map());
  expect(listed()).toEqual(["2026-11-07", "Garden", "Office"]);
});
