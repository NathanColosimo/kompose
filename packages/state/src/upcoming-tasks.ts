import type { Task } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";

type DatedTask = Pick<
  Task,
  | "dueDate"
  | "isException"
  | "seriesMasterId"
  | "startDate"
  | "startTime"
  | "status"
>;

/**
 * Unfinished tasks that start, or with no start are due, after `today`,
 * by day. In a day, tasks with no time come first (those that start, then
 * those due), as Today lists them, then the rest by time.
 *
 * A repeat is on each of its days in the next week. One with none there is
 * listed once, on its next day: weeks of a daily one would bury the rest.
 * A day changed by hand is always listed.
 */
export function upcomingDays<T extends DatedTask>(
  tasks: readonly T[],
  today: Temporal.PlainDate
): { date: Temporal.PlainDate; tasks: T[] }[] {
  const upcoming: { date: Temporal.PlainDate; task: T }[] = [];
  for (const task of tasks) {
    const date = task.startDate ?? task.dueDate;
    if (
      task.status !== "done" &&
      date &&
      Temporal.PlainDate.compare(date, today) > 0
    ) {
      upcoming.push({ date, task });
    }
  }
  const midnight = new Temporal.PlainTime();
  upcoming.sort(
    (a, b) =>
      Temporal.PlainDate.compare(a.date, b.date) ||
      Number(a.task.startTime !== null) - Number(b.task.startTime !== null) ||
      Number(a.task.startDate === null) - Number(b.task.startDate === null) ||
      Temporal.PlainTime.compare(
        a.task.startTime ?? midnight,
        b.task.startTime ?? midnight
      )
  );

  const days: { date: Temporal.PlainDate; tasks: T[] }[] = [];
  const weekEnd = today.add({ weeks: 1 });
  const listedSeries = new Set<string>();
  for (const { date, task } of upcoming) {
    if (task.seriesMasterId && !task.isException) {
      if (
        listedSeries.has(task.seriesMasterId) &&
        Temporal.PlainDate.compare(date, weekEnd) > 0
      ) {
        continue;
      }
      listedSeries.add(task.seriesMasterId);
    }
    const last = days.at(-1);
    if (last?.date.equals(date)) {
      last.tasks.push(task);
    } else {
      days.push({ date, tasks: [task] });
    }
  }
  return days;
}
