import { expect, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import { QueryClient } from "@tanstack/query-core";
import { atom, createStore } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import { Temporal } from "temporal-polyfill";
import type { StateConfig } from "../config";
import { stateConfigAtom } from "../config";
import { steadyTasks, TASKS_QUERY_KEY } from "./tasks";

test("an edited task keeps its time in the open list until another is opened", async () => {
  const store = createStore();
  const client = new QueryClient();
  store.set(queryClientAtom, client);
  store.set(stateConfigAtom, {} as StateConfig);
  const listAtom = atom("inbox");
  const steadyTasksAtom = steadyTasks(listAtom);
  const at = (hour: number) =>
    Temporal.Instant.from(`2026-12-22T${hour}:00:00Z`);
  const show = (...tasks: Partial<Task>[]) =>
    client.setQueryData(TASKS_QUERY_KEY, tasks as Task[]);
  const listed = () =>
    store
      .get(steadyTasksAtom)
      .tasks.map(({ title, updatedAt }) => `${title} ${updatedAt}`);

  show(
    { id: "1", startDate: null, title: "Bread", updatedAt: at(10) },
    {
      id: "2",
      startDate: Temporal.PlainDate.from("2026-12-23"),
      title: "Planned",
      updatedAt: at(11),
    }
  );
  const changed = new Promise<void>((resolve) => {
    store.sub(steadyTasksAtom, resolve);
  });
  show(
    { id: "1", startDate: null, title: "Rye bread", updatedAt: at(12) },
    { id: "2", startDate: null, title: "Back in Inbox", updatedAt: at(13) },
    { id: "3", startDate: null, title: "New", updatedAt: at(14) }
  );
  await changed;
  expect(listed()).toEqual([
    "Rye bread 2026-12-22T10:00:00Z",
    "Back in Inbox 2026-12-22T13:00:00Z",
    "New 2026-12-22T14:00:00Z",
  ]);

  store.set(listAtom, "today");
  expect(listed()[0]).toBe("Rye bread 2026-12-22T12:00:00Z");
});
