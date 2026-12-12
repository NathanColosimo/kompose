import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";

type DatedTask = Pick<
  TaskSelectDecoded,
  "dueDate" | "startDate" | "startTime" | "status"
>;

/**
 * Unfinished tasks that start, or with no start are due, after `today`,
 * by day. In a day, tasks with no time come first (those that start, then
 * those due), as Today lists them, then the rest by time.
 */
export function upcomingDays<Task extends DatedTask>(
  tasks: readonly Task[],
  today: Temporal.PlainDate
): { date: Temporal.PlainDate; tasks: Task[] }[] {
  const upcoming: { date: Temporal.PlainDate; task: Task }[] = [];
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

  const days: { date: Temporal.PlainDate; tasks: Task[] }[] = [];
  for (const { date, task } of upcoming) {
    const last = days.at(-1);
    if (last?.date.equals(date)) {
      last.tasks.push(task);
    } else {
      days.push({ date, tasks: [task] });
    }
  }
  return days;
}
