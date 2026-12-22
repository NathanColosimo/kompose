import type { AppRouterClient } from "@kompose/api/routers/index";
import type {
  TaskSelectDecoded,
  TaskSnapshot,
} from "@kompose/api/routers/task/contract";
import { projectTasks } from "@kompose/api/routers/task/occurrences";
import {
  matchingTasks,
  previousUneditedTask,
  uneditedTasks,
} from "@kompose/api/routers/task/search";
import { atom } from "jotai";
import { atomWithQuery } from "jotai-tanstack-query";
import { Temporal } from "temporal-polyfill";
import { getStateConfig } from "../config";
import { timezoneAtom, todayPlainDateAtom } from "./current-date";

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
  return data ? matchingTasks(data, { today: get(todayPlainDateAtom) }) : [];
});

const pagesAtom = atom(1);
const historyStartAtom = atom((get) =>
  get(todayPlainDateAtom).subtract({ days: 90 * get(pagesAtom) })
);

export function hasEarlierTasks(
  snapshot: TaskSnapshot,
  start: Temporal.PlainDate,
  loaded: TaskSelectDecoded[]
) {
  const ids = new Set(loaded.map((task) => task.id));
  const before = (date: Temporal.PlainDate | null) =>
    date && Temporal.PlainDate.compare(date, start) < 0;
  const missed = (task: TaskSelectDecoded | null | undefined) =>
    task &&
    task.status !== "done" &&
    ((task.startTime && before(task.startDate)) || before(task.dueDate));
  return snapshot.series.some((series) => {
    const { template, exceptions } = series;
    if (
      exceptions.some(({ task }) => task && !ids.has(task.id) && missed(task))
    ) {
      return true;
    }
    if (!missed(template)) {
      return false;
    }
    // Either the scheduled start or the deadline can make a task overdue.
    const offset =
      template.dueDate && template.startDate.until(template.dueDate);
    const cutoff =
      offset && (!template.startTime || offset.sign < 0)
        ? start.subtract(offset)
        : start;
    return !!previousUneditedTask(series, cutoff, ids);
  });
}

export const earlierTasksAtom = atom(
  (get) => {
    const snapshot = get(tasksQueryAtom).data;
    return (
      !!snapshot &&
      hasEarlierTasks(
        snapshot,
        get(historyStartAtom),
        get(taskSelectorAtom)(snapshot)
      )
    );
  },
  (_get, set) => set(pagesAtom, (n) => n + 1)
);

// All observers share one expansion per snapshot. A clock tick changes
// presentation only.
export const taskSelectorAtom = atom((get) => {
  const today = get(todayPlainDateAtom);
  const timeZone = get(timezoneAtom);
  const from = get(historyStartAtom);
  const to = today.add({ days: 91 });
  const tomorrow = today.add({ days: 1 });
  const cache = new WeakMap<TaskSnapshot, TaskSelectDecoded[]>();
  return (snapshot: TaskSnapshot) => {
    const cached = cache.get(snapshot);
    if (cached) {
      return cached;
    }
    const tasks = projectTasks(snapshot, { from, to, timeZone });
    // Upcoming needs the next date of a sparse series even when its first
    // future occurrence is beyond the calendar preload.
    const ids = new Set(tasks.map((t) => t.id));
    for (const series of snapshot.series) {
      const [next] = uneditedTasks(series, {
        startDateMin: tomorrow,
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
