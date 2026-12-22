import type { AppRouterClient } from "@kompose/api/routers/index";
import type {
  TaskSelectDecoded,
  TaskSnapshot,
} from "@kompose/api/routers/task/contract";
import { projectTasks } from "@kompose/api/routers/task/occurrences";
import { matchingTasks, uneditedTasks } from "@kompose/api/routers/task/search";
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
  return data ? matchingTasks(data, { today: get(todayPlainDateAtom) }) : [];
});

// A distant calendar page must not add a second, disconnected stretch of
// dates to Upcoming or reveal overdue tasks that Today hasn't paged in.
export const calendarTasksAtom = atom((get) => {
  const snapshot = get(tasksQueryAtom).data;
  if (!snapshot) {
    return [];
  }
  const selected = get(currentDateAtom);
  return projectTasks(snapshot, {
    from: selected.subtract({ days: 42 }),
    to: selected.add({ days: 43 }),
    timeZone: get(timezoneAtom),
  });
});

const pagesAtom = atom(1);
const historyStartAtom = atom((get) =>
  get(todayPlainDateAtom).subtract({ days: 90 * get(pagesAtom) })
);

export function hasEarlierTasks(
  snapshot: TaskSnapshot,
  start: Temporal.PlainDate
) {
  const before = (date: Temporal.PlainDate | null) =>
    date && Temporal.PlainDate.compare(date, start) < 0;
  const missed = (task: TaskSelectDecoded | null | undefined) =>
    task &&
    task.status !== "done" &&
    ((task.startTime && before(task.startDate)) || before(task.dueDate));
  return snapshot.series.some((series) => {
    const { template, exceptions } = series;
    if (exceptions.some(({ task }) => missed(task))) {
      return true;
    }
    if (!missed(template)) {
      return false;
    }
    // Unchanged tasks share a due offset. Only the first open slot
    // can tell us whether any of them still predate the loaded page.
    const [first] = uneditedTasks(series, {
      startDateMin: template.startDate,
      limit: 1,
    });
    return !!missed(first);
  });
}

export const earlierTasksAtom = atom(
  (get) => {
    const snapshot = get(tasksQueryAtom).data;
    return !!snapshot && hasEarlierTasks(snapshot, get(historyStartAtom));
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
