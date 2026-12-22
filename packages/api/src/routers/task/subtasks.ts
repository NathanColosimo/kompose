import { Temporal } from "temporal-polyfill";

/**
 * The date rule for subtasks, which the server enforces and the apps check
 * before saving: a subtask's start and due dates each fall within its
 * parent's, inclusive. An unset date always fits, and an end the parent
 * leaves unset doesn't bound.
 *
 * A task with blocks (documents/task-blocks.md) has no start of its own: its
 * `startDate` copies its next open block, and moves on as the user works. So
 * for a subtask each unconfirmed block has to fall within the parent's dates
 * instead, while a confirmed one is a record and stays, and a parent with
 * blocks bounds by its due date alone.
 */

interface Dates {
  dueDate: Temporal.PlainDate | null;
  startDate: Temporal.PlainDate | null;
}

/** What the rule reads of a task. */
export interface TaskDates extends Dates {
  blocks: readonly {
    startDate: Temporal.PlainDate;
    workedMinutes: number | null;
  }[];
}

/** The dates a task's subtasks must fall within. */
export function subtaskBounds({
  blocks,
  dueDate,
  startDate,
}: TaskDates): Dates {
  return { dueDate, startDate: blocks.length > 0 ? null : startDate };
}

/**
 * `date` moved to the nearest day of the parent's dates. The start is held
 * last: a parent that starts after its due date, as "Do today" leaves an
 * overdue one, keeps its subtasks on its start day.
 */
function clamp<T extends Temporal.PlainDate | null>(
  date: T,
  parent: TaskDates
): T | Temporal.PlainDate {
  const { dueDate, startDate } = subtaskBounds(parent);
  let moved: T | Temporal.PlainDate = date;
  if (moved && dueDate && Temporal.PlainDate.compare(moved, dueDate) > 0) {
    moved = dueDate;
  }
  if (moved && startDate && Temporal.PlainDate.compare(moved, startDate) < 0) {
    moved = startDate;
  }
  return moved;
}

/**
 * The subtask's dates and unconfirmed blocks, each moved to the nearest day
 * inside the parent's.
 */
export function moveSubtaskInsideParent<
  Block extends TaskDates["blocks"][number],
>(
  { blocks, dueDate, startDate }: Dates & { blocks: readonly Block[] },
  parent: TaskDates
) {
  return {
    blocks: blocks.map((block) =>
      block.workedMinutes === null
        ? { ...block, startDate: clamp(block.startDate, parent) }
        : block
    ),
    dueDate: clamp(dueDate, parent),
    startDate: clamp(startDate, parent),
  };
}

export function isSubtaskInsideParent(
  { blocks, dueDate, startDate }: TaskDates,
  parent: TaskDates
): boolean {
  const starts =
    blocks.length > 0
      ? blocks
          .filter((block) => block.workedMinutes === null)
          .map((block) => block.startDate)
      : [startDate];
  return [dueDate, ...starts].every(
    (date) => date === null || date.equals(clamp(date, parent))
  );
}
