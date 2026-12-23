import { expect, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import { QueryClient } from "@tanstack/query-core";
import { atom, createStore } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import { Temporal } from "temporal-polyfill";
import type { StateConfig } from "../config";
import { stateConfigAtom } from "../config";
import { getTagTaskSections } from "../hooks/use-tag-task-sections";
import { getTaskSections } from "../hooks/use-task-sections";
import { steadyTasks, TASKS_QUERY_KEY } from "./tasks";

test("an edited task keeps its place in the open list, leaves it at once, and Undo returns it there", async () => {
  const store = createStore();
  const client = new QueryClient();
  store.set(queryClientAtom, client);
  store.set(stateConfigAtom, {} as StateConfig);
  const listAtom = atom("inbox");
  const steadyTasksAtom = steadyTasks(listAtom);
  const now = Temporal.ZonedDateTime.from("2026-12-22T15:00[UTC]");
  const today = now.toPlainDate();
  const task = (title: string, hour: number, rest: Partial<Task> = {}) =>
    ({
      dueDate: null,
      durationMinutes: 30,
      seriesMasterId: null,
      startDate: null,
      startTime: null,
      status: "todo",
      tags: [{ id: "home" }],
      updatedAt: now.with({ hour }).toInstant(),
      ...rest,
      id: title.slice(0, 1),
      title,
    }) as Task;
  const context = { now, targetDate: today, timeZone: "UTC", today };
  const lists = () => {
    const { tasks } = store.get(steadyTasksAtom);
    return {
      inbox: getTaskSections(tasks, context).inboxTasks.map((t) => t.title),
      home: getTagTaskSections(tasks, "home", context).todoTasks.map(
        (t) => t.title
      ),
    };
  };

  client.setQueryData(TASKS_QUERY_KEY, [
    task("Apples", 9),
    task("Bread", 8),
    task("Cheese", 7),
    task("Dates", 6),
    task("Eggs", 5, { startDate: today }),
    task("Grapes", 4),
  ]);
  let onChange: (() => void) | undefined;
  store.sub(steadyTasksAtom, () => onChange?.());
  const change = (tasks: Task[]) =>
    new Promise<void>((resolve) => {
      onChange = resolve;
      client.setQueryData(TASKS_QUERY_KEY, tasks);
    });
  await change([
    task("Apples", 9),
    task("Bread", 10, { startDate: today }),
    task("Cheese, blue", 11),
    task("Dates", 12, { tags: [] }),
    task("Eggs", 13),
    task("Figs", 14),
    task("Grapes", 15, { status: "done" }),
  ]);
  expect(lists()).toEqual({
    inbox: ["Figs", "Eggs", "Apples", "Cheese, blue", "Dates"],
    home: ["Bread", "Figs", "Eggs", "Apples", "Cheese, blue"],
  });

  // Undo brings back the day taken off, and a deleted task.
  await change([task("Apples", 9), task("Bread", 16)]);
  await change([
    task("Apples", 9),
    task("Bread", 16),
    task("Cheese, blue", 11),
    task("Dates", 12),
  ]);
  expect(lists().inbox).toEqual(["Apples", "Bread", "Cheese, blue", "Dates"]);

  store.set(listAtom, "today");
  expect(lists().inbox).toEqual(["Bread", "Dates", "Cheese, blue", "Apples"]);
});
