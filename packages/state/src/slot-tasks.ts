import type { Task } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { searchTasks } from "./task-search";

type SlotTask = Pick<
  Task,
  | "dueDate"
  | "isException"
  | "seriesMasterId"
  | "startDate"
  | "startTime"
  | "status"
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

/**
 * With one task of each repeat, whose days are loaded months ahead: the last
 * up to `day`, the slot's, or else the next. Every one of its tasks that is
 * overdue, or was changed on its own, is offered too, and never as that next.
 */
export function slotTasks<T extends SlotTask>(
  tasks: readonly T[],
  today: Temporal.PlainDate,
  day = today
): SlotTasks<T> {
  const offered: SlotTasks<T> = { due: [], inbox: [], later: [] };
  const dated: { day: Temporal.PlainDate; task: T }[] = [];
  for (const task of tasks) {
    if (task.status === "done" || task.startTime !== null) {
      continue;
    }
    const wanted = wantedBy(task);
    if (wanted && Temporal.PlainDate.compare(wanted, today) <= 0) {
      dated.push({ day: wanted, task });
    } else if (task.startDate) {
      offered.later.push(task);
    } else {
      offered.inbox.push(task);
    }
  }
  offered.due = dated
    .sort((a, b) => Temporal.PlainDate.compare(a.day, b.day))
    .map(({ task }) => task);
  offered.later.sort((a, b) =>
    Temporal.PlainDate.compare(a.startDate ?? today, b.startDate ?? today)
  );
  const isOnItsOwn = (task: T) =>
    task.isException ||
    (task.dueDate && Temporal.PlainDate.compare(task.dueDate, today) < 0);
  const ofRepeat = new Map<string, T>();
  for (const task of [...offered.due, ...offered.later]) {
    const { seriesMasterId, startDate } = task;
    if (
      seriesMasterId &&
      startDate &&
      (Temporal.PlainDate.compare(startDate, day) <= 0 ||
        !(ofRepeat.has(seriesMasterId) || isOnItsOwn(task)))
    ) {
      ofRepeat.set(seriesMasterId, task);
    }
  }
  const isOffered = (task: T) =>
    !(task.seriesMasterId && task.startDate) ||
    isOnItsOwn(task) ||
    ofRepeat.get(task.seriesMasterId) === task;
  return {
    due: offered.due.filter(isOffered),
    inbox: offered.inbox,
    later: offered.later.filter(isOffered),
  };
}
