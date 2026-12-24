import { afterAll, beforeAll, expect, jest, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { createORPCClient } from "@orpc/client";
import { createStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import { stateConfigAtom } from "../config";
import { getTaskSections } from "../hooks/use-task-sections";
import { timezoneAtom, todayTickAtom } from "./current-date";
import { keptRowsAtom, listedNowAtom, listedTasksAtom } from "./kept-rows";
import { tasksQueryAtom } from "./tasks";

const today = Temporal.PlainDate.from("2026-11-06");

beforeAll(() => {
  jest.useFakeTimers({ now: new Date("2026-11-06T10:30:00Z") });
});
afterAll(() => {
  jest.useRealTimers();
});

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
  const store = createStore();
  store.set(timezoneAtom, "UTC");
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: () => Promise.resolve([{ ...dentist }]),
    }),
  });
  store.sub(listedNowAtom, () => undefined);
  store.sub(listedTasksAtom, () => undefined);
  const load = async () => {
    await store.get(tasksQueryAtom).refetch();
    jest.advanceTimersByTime(0);
  };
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
