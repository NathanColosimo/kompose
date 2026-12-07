import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { inOrder } from "@kompose/api/routers/task/order";
import { Temporal } from "temporal-polyfill";

type SlotTask = Pick<
  TaskSelectDecoded,
  | "createdAt"
  | "dueDate"
  | "id"
  | "sortKey"
  | "startDate"
  | "startTime"
  | "status"
>;

/**
 * The tasks a slot on the calendar can take: those still to do that have no
 * start time, in the order they are offered.
 */
export interface SlotTasks<Task> {
  /** Dated or due today or before, the longest waiting first. */
  due: Task[];
  /** With no date, in the order the Inbox lists them. */
  inbox: Task[];
  /** Dated after today, the soonest first. */
  later: Task[];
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

export function slotTasks<Task extends SlotTask>(
  tasks: readonly Task[],
  today: Temporal.PlainDate
): SlotTasks<Task> {
  const offered: SlotTasks<Task> = { due: [], inbox: [], later: [] };
  const dated: { day: Temporal.PlainDate; task: Task }[] = [];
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
  offered.inbox = inOrder(offered.inbox);
  offered.later.sort((a, b) =>
    Temporal.PlainDate.compare(a.startDate ?? today, b.startDate ?? today)
  );
  return offered;
}
