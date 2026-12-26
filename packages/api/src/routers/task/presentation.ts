import { Temporal } from "temporal-polyfill";
import type { Task } from "./contract";

export type TaskSearchSidebarView = "inbox" | "today";

export type TaskSearchDestination =
  | { kind: "calendar"; date: Temporal.PlainDate }
  | { date?: Temporal.PlainDate; kind: "sidebar"; view: TaskSearchSidebarView }
  | { kind: "unmapped"; reason: string };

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

/** Date-view membership and search routing share these rules; see documents/state.md. */
export function deriveTaskPresentation(
  task: Task,
  context: TaskPresentationContext
): TaskPresentation {
  const { now, timeZone, today } = context;
  const targetDate = context.targetDate ?? today;
  const done = task.status === "done";
  const scheduled = task.startDate !== null && task.startTime !== null;
  const inbox =
    !done && task.seriesMasterId === null && task.startDate === null;
  const overdue =
    !done &&
    ((task.dueDate !== null &&
      Temporal.PlainDate.compare(task.dueDate, today) < 0) ||
      (task.startDate !== null &&
        task.startTime !== null &&
        Temporal.ZonedDateTime.compare(
          task.startDate
            .toZonedDateTime({ plainTime: task.startTime, timeZone })
            .add({ minutes: task.durationMinutes }),
          now
        ) < 0));
  const completedDate = localCompletionDate(task, timeZone);
  const isTargetToday = targetDate.equals(today);

  let section: TaskPresentation["section"] = null;
  if (done) {
    section = completedDate?.equals(targetDate) ? "done" : null;
  } else if (isTargetToday && overdue) {
    section = "overdue";
  } else if (task.startDate?.equals(targetDate)) {
    section = scheduled ? "planned" : "unplanned";
  } else if (
    isTargetToday &&
    task.seriesMasterId === null &&
    task.startDate !== null &&
    task.startTime === null &&
    Temporal.PlainDate.compare(task.startDate, today) < 0
  ) {
    section = "unplanned";
  } else if (isTargetToday && task.dueDate?.equals(today)) {
    // Due today is today's work, whatever its start.
    section = "unplanned";
  }

  return {
    destination: getSearchDestination(task, {
      completedDate,
      inbox,
      overdue,
      today,
    }),
    inbox,
    section,
  };
}

/** When it became overdue: at the start of its due date, or at its start time. */
const overdueSince = (
  { dueDate, startDate, startTime }: Task,
  timeZone: string
): number =>
  Math.min(
    dueDate?.toZonedDateTime(timeZone).epochMilliseconds ??
      Number.POSITIVE_INFINITY,
    startDate && startTime
      ? startDate.toZonedDateTime({ plainTime: startTime, timeZone })
          .epochMilliseconds
      : Number.POSITIVE_INFINITY
  );

/** Overdue the longest first. */
export const sortOverdue = (overdueTasks: Task[], timeZone: string): Task[] =>
  overdueTasks.sort(
    (a, b) => overdueSince(a, timeZone) - overdueSince(b, timeZone)
  );
