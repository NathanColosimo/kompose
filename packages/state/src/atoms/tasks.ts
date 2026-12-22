import type { AppRouterClient } from "@kompose/api/routers/index";
import type {
  TaskSelectDecoded,
  TaskSnapshot,
} from "@kompose/api/routers/task/contract";
import { projectTasks } from "@kompose/api/routers/task/occurrences";
import { uneditedTasks } from "@kompose/api/routers/task/search";
import { atom } from "jotai";
import { atomWithQuery } from "jotai-tanstack-query";
import { Temporal } from "temporal-polyfill";
import { getStateConfig } from "../config";
import {
  currentDateAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "./current-date";

export const TASKS_QUERY_KEY = ["tasks", "snapshot"] as const;
export function tasksQueryOptions(orpc: AppRouterClient) {
  return {
    queryFn: () => orpc.tasks.snapshot(),
    queryKey: TASKS_QUERY_KEY,
    staleTime: 1000 * 60 * 5,
  };
}
export const tasksQueryAtom = atomWithQuery((get) =>
  tasksQueryOptions(getStateConfig(get).orpc)
);

/** Text search includes all saved edits, even outside the calendar window. */
export const searchableTasksAtom = atom((get) => {
  const data = get(tasksQueryAtom).data;
  if (!data) {
    return [];
  }
  const tasks = [...data.standalone];
  for (const series of data.series) {
    tasks.push(...uneditedTasks(series, {}));
    for (const { task } of series.exceptions) {
      if (task) {
        tasks.push(task);
      }
    }
  }
  return tasks;
});

const pagesAtom = atom(1);
const historyStartAtom = atom((get) =>
  get(todayPlainDateAtom).subtract({ days: 90 * get(pagesAtom) })
);

export const earlierTasksAtom = atom(
  (get) => {
    const start = get(historyStartAtom);
    const before = (date: Temporal.PlainDate | null) =>
      date && Temporal.PlainDate.compare(date, start) < 0;
    return (
      get(tasksQueryAtom).data?.series.some(
        ({ template, exceptions }) =>
          (template.startTime && before(template.startDate)) ||
          before(template.dueDate) ||
          exceptions.some(
            ({ task }) =>
              task &&
              task.status !== "done" &&
              ((task.startTime && before(task.startDate)) ||
                before(task.dueDate))
          )
      ) ?? false
    );
  },
  (_get, set) => set(pagesAtom, (n) => n + 1)
);

// All observers share one expansion per snapshot. A clock tick changes
// presentation only. Jumping the calendar never expands the gap to today.
export const taskSelectorAtom = atom((get) => {
  const today = get(todayPlainDateAtom);
  const selected = get(currentDateAtom);
  const timeZone = get(timezoneAtom);
  const from = get(historyStartAtom);
  const to = today.add({ days: 91 });
  const windows = [{ from, to, timeZone }];
  const visible = {
    from: selected.subtract({ days: 42 }),
    to: selected.add({ days: 43 }),
    timeZone,
  };
  if (
    Temporal.PlainDate.compare(visible.from, from) < 0 ||
    Temporal.PlainDate.compare(visible.to, to) > 0
  ) {
    windows.push(visible);
  }
  const cache = new WeakMap<TaskSnapshot, TaskSelectDecoded[]>();
  return (snapshot: TaskSnapshot) => {
    const cached = cache.get(snapshot);
    if (cached) {
      return cached;
    }
    const tasks = projectTasks(snapshot, windows);
    // Upcoming needs the next date of a sparse series even when its first
    // future occurrence is beyond the calendar preload.
    const ids = new Set(tasks.map((t) => t.id));
    for (const series of snapshot.series) {
      const [next] = uneditedTasks(series, {
        startDateMin: today.add({ days: 1 }),
        limit: 1,
      });
      if (next && !ids.has(next.id)) {
        tasks.push(next);
      }
      for (const { task } of series.exceptions) {
        if (
          task?.startDate &&
          Temporal.PlainDate.compare(task.startDate, to) >= 0 &&
          !ids.has(task.id)
        ) {
          tasks.push(task);
        }
      }
    }
    cache.set(snapshot, tasks);
    return tasks;
  };
});
