import type { Task } from "@kompose/api/routers/task/contract";
import { subtasksUnderParents } from "@kompose/api/routers/task/subtasks";
import { Temporal } from "temporal-polyfill";

type DatedTask = Pick<
  Task,
  | "createdAt"
  | "dueDate"
  | "id"
  | "parentTaskId"
  | "startDate"
  | "startTime"
  | "status"
  | "subtaskPosition"
>;

/** Those with no time first. */
const byStartTime = (a: DatedTask, b: DatedTask): number =>
  a.startTime && b.startTime
    ? Temporal.PlainTime.compare(a.startTime, b.startTime)
    : Number(a.startTime !== null) - Number(b.startTime !== null);

/**
 * Unfinished tasks that start, or with no start are due, after `today`,
 * by day. In a day, tasks with no time come first (those that start, then
 * those due), as Today lists them, then the rest by time. A subtask with no
 * time goes with its parent on that day, even once the parent is done.
 */
export function upcomingDays<T extends DatedTask>(
  tasks: readonly T[],
  today: Temporal.PlainDate
): { date: Temporal.PlainDate; tasks: T[] }[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const upcoming: { date: Temporal.PlainDate; goesBy: T; task: T }[] = [];
  for (const task of subtasksUnderParents(tasks)) {
    const date = task.startDate ?? task.dueDate;
    if (
      task.status !== "done" &&
      date &&
      Temporal.PlainDate.compare(date, today) > 0
    ) {
      const parent = task.parentTaskId && byId.get(task.parentTaskId);
      upcoming.push({
        date,
        goesBy:
          parent &&
          !task.startTime &&
          (parent.startDate ?? parent.dueDate)?.equals(date)
            ? parent
            : task,
        task,
      });
    }
  }
  upcoming.sort(
    (a, b) =>
      Temporal.PlainDate.compare(a.date, b.date) ||
      byStartTime(a.goesBy, b.goesBy) ||
      Number(a.goesBy.startDate === null) - Number(b.goesBy.startDate === null)
  );

  const days: { date: Temporal.PlainDate; tasks: T[] }[] = [];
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
