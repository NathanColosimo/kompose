import { expect, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import { commandBarTaskOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import { stateConfigAtom } from "@kompose/state/config";
import { tasksByDay } from "@kompose/state/day-items";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { renderToStaticMarkup } from "react-dom/server";
import { Temporal } from "temporal-polyfill";
import { orpc } from "@/utils/orpc";
import { TimedBlocks } from "./timed-blocks";

test("a task over midnight picked in the command bar opens on its first day only", () => {
  const date = Temporal.PlainDate.from("2026-12-13");
  const now = Temporal.Now.instant();
  const task: Task = {
    completedAt: null,
    createdAt: now,
    description: null,
    dueDate: null,
    durationMinutes: 120,
    id: "task",
    isException: false,
    links: [],
    parentTaskId: null,
    recurrence: null,
    seriesMasterId: null,
    startDate: date,
    startTime: Temporal.PlainTime.from("23:00"),
    status: "todo",
    subtaskPosition: 0,
    tags: [],
    title: "Night train",
    updatedAt: now,
    userId: "user",
  };
  const store = createStore();
  store.set(stateConfigAtom, { orpc });
  store.set(commandBarTaskOpenRequestAtom, {
    date,
    requestId: "request",
    target: "calendar",
    taskId: task.id,
  });
  const items = {
    allDay: new Map(),
    allDayTasks: new Map(),
    tasks: tasksByDay([task], "UTC").timed,
    timed: new Map(),
    workouts: new Map(),
  };
  const isOpen = (day: Temporal.PlainDate) =>
    renderToStaticMarkup(
      <Provider store={store}>
        <QueryClientProvider client={new QueryClient()}>
          <TimedBlocks day={day.toString()} items={items} maxColumns={3} />
        </QueryClientProvider>
      </Provider>
    ).includes('aria-expanded="true"');

  expect([isOpen(date), isOpen(date.add({ days: 1 }))]).toEqual([true, false]);
});
