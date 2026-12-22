import { Temporal } from "temporal-polyfill";

/**
 * The date rule for subtasks, which the server enforces and the apps check
 * before saving: a subtask's start and due dates each fall within its
 * parent's, inclusive. An unset date always fits, and an end the parent
 * leaves unset doesn't bound.
 */

interface Dates {
  dueDate: Temporal.PlainDate | null;
  startDate: Temporal.PlainDate | null;
}

/**
 * `date` moved to the nearest day of the parent's dates. The start is held
 * last: a parent that starts after its due date, as "Do today" leaves an
 * overdue one, keeps its subtasks on its start day.
 */
function clamp(
  date: Temporal.PlainDate | null,
  { dueDate, startDate }: Dates
): Temporal.PlainDate | null {
  let moved = date;
  if (moved && dueDate && Temporal.PlainDate.compare(moved, dueDate) > 0) {
    moved = dueDate;
  }
  if (moved && startDate && Temporal.PlainDate.compare(moved, startDate) < 0) {
    moved = startDate;
  }
  return moved;
}

/** The subtask's dates, each moved to the nearest day inside the parent's. */
export function moveSubtaskInsideParent(subtask: Dates, parent: Dates): Dates {
  return {
    dueDate: clamp(subtask.dueDate, parent),
    startDate: clamp(subtask.startDate, parent),
  };
}

export function isSubtaskInsideParent(subtask: Dates, parent: Dates): boolean {
  const stays = (date: Temporal.PlainDate | null) =>
    date === null || date.equals(clamp(date, parent) ?? date);
  return stays(subtask.startDate) && stays(subtask.dueDate);
}
