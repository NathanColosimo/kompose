import { Temporal } from "temporal-polyfill";
import type { Task, TaskChanges } from "./contract";

export type TaskSearchDestination =
  | { kind: "calendar"; date: Temporal.PlainDate }
  | { date: Temporal.PlainDate; kind: "sidebar"; view: "today" }
  | { date?: never; kind: "sidebar"; view: "inbox" }
  | { kind: "unmapped"; reason: string };

export type TaskSearchSidebarView = Extract<
  TaskSearchDestination,
  { kind: "sidebar" }
>["view"];

export interface TaskPresentationContext {
  now: Temporal.ZonedDateTime;
  targetDate?: Temporal.PlainDate;
  timeZone: string;
  today: Temporal.PlainDate;
}

/** A date view's sections, in the order the Today list shows them. */
export const TODAY_SECTION_ORDER = [
  "overdue",
  "unplanned",
  "planned",
  "done",
] as const;

export interface TaskPresentation {
  destination: TaskSearchDestination;
  inbox: boolean;
  section: (typeof TODAY_SECTION_ORDER)[number] | null;
}

/**
 * The local day a done task was finished. Null for a task that isn't done
 * or has no completion time: it is in no day's Done.
 */
function localCompletionDate(
  task: Pick<Task, "completedAt" | "status">,
  timeZone: string
): Temporal.PlainDate | null {
  return task.status === "done" && task.completedAt
    ? task.completedAt.toZonedDateTimeISO(timeZone).toPlainDate()
    : null;
}

function getSearchDestination(
  task: Task,
  {
    completedDate,
    inbox,
    overdue,
    today,
  }: {
    completedDate: Temporal.PlainDate | null;
    inbox: boolean;
    overdue: boolean;
    today: Temporal.PlainDate;
  }
): TaskSearchDestination {
  if (task.startDate && task.startTime) {
    return { date: task.startDate, kind: "calendar" };
  }
  if (inbox) {
    return { kind: "sidebar", view: "inbox" };
  }
  if (overdue || completedDate) {
    // Sidebar "today" follows the selected date, so navigation must set it.
    return { date: completedDate ?? today, kind: "sidebar", view: "today" };
  }
  if (task.startDate) {
    return { date: task.startDate, kind: "sidebar", view: "today" };
  }
  return {
    kind: "unmapped",
    reason: "Task is searchable but not currently mounted in Inbox or Today.",
  };
}

/** A task without a time is never over. */
function isTimeOver(
  {
    durationMinutes,
    startDate,
    startTime,
  }: Pick<Task, "durationMinutes" | "startDate" | "startTime">,
  now: Temporal.ZonedDateTime
) {
  return (
    startDate !== null &&
    startTime !== null &&
    Temporal.ZonedDateTime.compare(
      startDate
        .toZonedDateTime({ plainTime: startTime, timeZone: now.timeZoneId })
        .add({ minutes: durationMinutes }),
      now
    ) < 0
  );
}

/**
 * What planning a task for a day changes; null is the Inbox. It keeps its
 * time, unless that's already over today: it would stay under Overdue. One
 * that's done is never there. A repeating task on its own day does stay there:
 * without a time it'd be in no list the day after.
 */
export function changesForDay(
  task: Task,
  startDate: Temporal.PlainDate | null,
  timeZone: string
): TaskChanges {
  const now = Temporal.Now.zonedDateTimeISO(timeZone);
  return startDate &&
    (task.status === "done" ||
      (task.seriesMasterId && task.originalDate?.equals(startDate)) ||
      !startDate.equals(now.toPlainDate()) ||
      !isTimeOver({ ...task, startDate }, now))
    ? { startDate }
    : { startDate, startTime: null };
}

/** The section of the list for `targetDate` that `task` is in, if any. */
function sectionOn(
  targetDate: Temporal.PlainDate,
  task: Task,
  {
    completedDate,
    overdue,
    today,
  }: {
    completedDate: Temporal.PlainDate | null;
    overdue: boolean;
    today: Temporal.PlainDate;
  }
): TaskPresentation["section"] {
  if (task.status === "done") {
    return completedDate?.equals(targetDate) ? "done" : null;
  }
  const isTargetToday = targetDate.equals(today);
  if (isTargetToday && overdue) {
    return "overdue";
  }
  if (task.startDate?.equals(targetDate)) {
    return task.startTime === null ? "unplanned" : "planned";
  }
  if (
    isTargetToday &&
    task.startDate !== null &&
    // Of a repeat, only a day that was moved: the others come back by themselves.
    (task.seriesMasterId === null ||
      (task.originalDate && !task.originalDate.equals(task.startDate))) &&
    task.startTime === null &&
    Temporal.PlainDate.compare(task.startDate, today) < 0
  ) {
    return "unplanned";
  }
  // Due today is today's work, whatever its start.
  return isTargetToday && task.dueDate?.equals(today) ? "unplanned" : null;
}

/** Date-view membership and search routing share these rules; see documents/state.md. */
export function deriveTaskPresentation(
  task: Task,
  context: TaskPresentationContext
): TaskPresentation {
  const { now, timeZone, today } = context;
  const done = task.status === "done";
  const inbox = !done && task.startDate === null;
  const overdue =
    !done &&
    ((task.dueDate !== null &&
      Temporal.PlainDate.compare(task.dueDate, today) < 0) ||
      isTimeOver(task, now.withTimeZone(timeZone)));
  const completedDate = localCompletionDate(task, timeZone);

  return {
    destination: getSearchDestination(task, {
      completedDate,
      inbox,
      overdue,
      today,
    }),
    inbox,
    section: sectionOn(context.targetDate ?? today, task, {
      completedDate,
      overdue,
      today,
    }),
  };
}

/**
 * Sorts a section of the list in place. A subtask stays right under its task
 * when that's in the section too.
 */
export function sortSection(
  section: Task[],
  compare: (a: Task, b: Task) => number
): Task[] {
  const tasks = new Map(section.map((task) => [task.id, task]));
  const leader = (task: Task) => tasks.get(task.parentTaskId ?? "") ?? task;
  return section.sort((a, b) => compare(leader(a), leader(b)));
}

/** When it became overdue: at the start of its due date, or at its start time. */
const overdueSince = ({ dueDate, startDate, startTime }: Task) =>
  startDate &&
  startTime &&
  !(dueDate && Temporal.PlainDate.compare(dueDate, startDate) <= 0)
    ? { date: startDate, startTime }
    : { date: dueDate, startTime: null };

/** Overdue's order: the longest overdue first. */
export function byOverdue(a: Task, b: Task): number {
  const [since, other] = [overdueSince(a), overdueSince(b)];
  // Every overdue task has one of the two dates. They aren't compared as text:
  // writing a date out is slow on the phone, and a sort compares thousands.
  return (
    (since.date && other.date
      ? Temporal.PlainDate.compare(since.date, other.date)
      : 0) || byStartTime(since, other)
  );
}

/** Planned's order. A task with no time comes first. */
export const byStartTime = (
  a: Pick<Task, "startTime">,
  b: Pick<Task, "startTime">
): number =>
  a.startTime && b.startTime
    ? Temporal.PlainTime.compare(a.startTime, b.startTime)
    : Number(a.startTime !== null) - Number(b.startTime !== null);
