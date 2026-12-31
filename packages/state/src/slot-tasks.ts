import type { Task } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { searchTasks } from "./task-search";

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

export function searchSlotTasks(
  { due, inbox, later }: SlotTasks<Task>,
  query: string
) {
  return searchTasks([...due, ...inbox, ...later], query).todo;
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
