import type { Task } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";

type SlotTask = Pick<
  Task,
  "dueDate" | "id" | "startDate" | "startTime" | "status" | "updatedAt"
>;

/** The tasks still to do that have no start time, in the order they are offered. */
export interface SlotTasks<T> {
  /** Dated or due today or before, the longest waiting first. */
  due: T[];
  /** With no start date and nothing due yet, in the order the Inbox lists them. */
  inbox: T[];
  /** Dated after today, the soonest first. */
  later: T[];
}

/** The day a task is wanted by: its date, or its due date when that is sooner. */
function wantedBy(task: SlotTask): Temporal.PlainDate | null {
  const { dueDate, startDate } = task;
  if (startDate && dueDate) {
    return Temporal.PlainDate.compare(startDate, dueDate) < 0
      ? startDate
      : dueDate;
  }
  return startDate ?? dueDate;
}

export function slotTasks<T extends SlotTask>(
  tasks: readonly T[],
  today: Temporal.PlainDate
): SlotTasks<T> {
  const offered: SlotTasks<T> = { due: [], inbox: [], later: [] };
  const dated: { day: Temporal.PlainDate; task: T }[] = [];
  for (const task of tasks) {
    if (task.status === "done" || task.startTime !== null) {
      continue;
    }
    const day = wantedBy(task);
    if (day && Temporal.PlainDate.compare(day, today) <= 0) {
      dated.push({ day, task });
    } else if (task.startDate) {
      offered.later.push(task);
    } else {
      offered.inbox.push(task);
    }
  }
  offered.due = dated
    .sort((a, b) => Temporal.PlainDate.compare(a.day, b.day))
    .map(({ task }) => task);
  offered.inbox.sort((a, b) =>
    Temporal.Instant.compare(b.updatedAt, a.updatedAt)
  );
  offered.later.sort((a, b) =>
    Temporal.PlainDate.compare(a.startDate ?? today, b.startDate ?? today)
  );
  return offered;
}

/**
 * The tasks the calendar's tray lists, given the last day in view. It takes
 * one task of a repeat, the last up to today or else the next, and stops a
 * week past that day: a daily habit is loaded months ahead and filled the
 * tray.
 */
export function trayTasks<T extends SlotTask & Pick<Task, "seriesMasterId">>(
  tasks: readonly T[],
  today: Temporal.PlainDate,
  lastDay: Temporal.PlainDate
): T[] {
  const { due, inbox, later } = slotTasks(tasks, today);
  const until = lastDay.add({ weeks: 1 });
  const lastDue = new Map(due.map((task) => [task.seriesMasterId, task]));
  const dueOnce = due.filter(
    (task) => !task.seriesMasterId || lastDue.get(task.seriesMasterId) === task
  );
  const series = new Set(lastDue.keys());
  const next = later.filter(({ seriesMasterId, startDate }) => {
    if (seriesMasterId && series.has(seriesMasterId)) {
      return false;
    }
    series.add(seriesMasterId);
    return startDate && Temporal.PlainDate.compare(startDate, until) <= 0;
  });
  return [...dueOnce, ...inbox, ...next];
}
