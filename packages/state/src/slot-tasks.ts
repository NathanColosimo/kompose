import type { Task } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { formatDayLabel } from "./temporal-utils";

type SlotTask = Pick<
  Task,
  | "createdAt"
  | "dueDate"
  | "id"
  | "seriesMasterId"
  | "startDate"
  | "startTime"
  | "status"
>;

/** The tasks still to do that have no start time, in the order they are offered. */
export interface SlotTasks<T> {
  /** Dated or due on the slot's own day. */
  day: T[];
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

const newestFirst = (a: SlotTask, b: SlotTask) =>
  Temporal.Instant.compare(b.createdAt, a.createdAt);

/**
 * With one task of each repeat: the slot's day's, or else the last up to
 * today, or else the next. A daily habit is loaded months ahead, and filled
 * the list.
 */
export function slotTasks<T extends SlotTask>(
  tasks: readonly T[],
  today: Temporal.PlainDate,
  slotDay?: Temporal.PlainDate
): SlotTasks<T> {
  const offered: SlotTasks<T> = { day: [], due: [], inbox: [], later: [] };
  const dated: { day: Temporal.PlainDate; task: T }[] = [];
  for (const task of tasks) {
    if (task.status === "done" || task.startTime !== null) {
      continue;
    }
    const day = wantedBy(task);
    if (
      slotDay &&
      (task.startDate?.equals(slotDay) || task.dueDate?.equals(slotDay))
    ) {
      offered.day.push(task);
    } else if (day && Temporal.PlainDate.compare(day, today) <= 0) {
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
  offered.inbox.sort(newestFirst);
  offered.later.sort((a, b) =>
    Temporal.PlainDate.compare(a.startDate ?? today, b.startDate ?? today)
  );
  const taken = new Map<string, T>();
  for (const task of [
    ...offered.day,
    ...offered.due.toReversed(),
    ...offered.later,
  ]) {
    if (task.seriesMasterId && !taken.has(task.seriesMasterId)) {
      taken.set(task.seriesMasterId, task);
    }
  }
  const isTaken = (task: T) =>
    !task.seriesMasterId || taken.get(task.seriesMasterId) === task;
  return {
    ...offered,
    due: offered.due.filter(isTaken),
    later: offered.later.filter(isTaken),
  };
}

/** What a slot on `day` can be filled with, under headings. */
export function slotSections<T extends SlotTask>(
  tasks: readonly T[],
  today: Temporal.PlainDate,
  day: Temporal.PlainDate
): { tasks: T[]; title: string }[] {
  const offered = slotTasks(tasks, today, day);
  // As Today says it: a day that has only been planned isn't a deadline.
  const isOverdue = ({ dueDate }: T) =>
    dueDate !== null && Temporal.PlainDate.compare(dueDate, today) < 0;
  const waiting = offered.due.filter((task) => !isOverdue(task));
  // As Today lists it: what was planned before is today's work, but not a
  // missed day of a repeat.
  const isTodays = ({ seriesMasterId }: T) =>
    seriesMasterId === null && day.equals(today);
  const others = [
    ...waiting.filter((task) => !isTodays(task)),
    ...offered.inbox,
    ...offered.later,
  ];
  return [
    {
      tasks: [...offered.day, ...waiting.filter(isTodays)],
      title: formatDayLabel(day, today),
    },
    { tasks: offered.due.filter(isOverdue), title: "Overdue" },
    { tasks: others.sort(newestFirst), title: "Other tasks" },
  ].filter((section) => section.tasks.length > 0);
}

/**
 * The tasks the calendar's tray lists, given the last day in view: up to a
 * week past that day.
 */
export function trayTasks<T extends SlotTask>(
  tasks: readonly T[],
  today: Temporal.PlainDate,
  lastDay: Temporal.PlainDate
): T[] {
  const { due, inbox, later } = slotTasks(tasks, today);
  const until = lastDay.add({ weeks: 1 });
  const soon = later.filter(
    ({ startDate }) =>
      startDate && Temporal.PlainDate.compare(startDate, until) <= 0
  );
  return [...due, ...inbox, ...soon];
}
