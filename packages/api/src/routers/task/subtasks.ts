import { Temporal } from "temporal-polyfill";
import { blockSchedule } from "./blocks";
import type { Task, TaskBlock } from "./contract";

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

export function parentRangeMessage(
  parent: TaskDates & Pick<Task, "title">,
  outside: Pick<Task, "title">[] = []
) {
  const { dueDate, startDate } = subtaskBounds(parent);
  const shortDate = { day: "numeric", month: "short" } as const;
  const ends = [
    startDate && `start ${startDate.toLocaleString(undefined, shortDate)}`,
    dueDate && `due ${dueDate.toLocaleString(undefined, shortDate)}`,
  ].filter(Boolean);
  const range = `Outside ${parent.title || "its parent"} range: ${ends.join(" - ")}`;
  if (!outside.length) {
    return range;
  }
  const titles = outside.map(({ title }) => title).sort();
  return `${range}. Subtasks outside this range: ${titles.join(", ")}.`;
}

/**
 * `date` moved to the nearest day of the parent's dates. The start is held
 * last: a parent that starts after its due date, as "Do today" leaves an
 * overdue one, keeps its subtasks on its start day.
 */
export function clampSubtaskDate<T extends Temporal.PlainDate | null>(
  date: T,
  { dueDate, startDate }: Dates
): T | Temporal.PlainDate {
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
export function moveSubtaskInsideParent(
  { blocks, dueDate, startDate }: Dates & { blocks: readonly TaskBlock[] },
  parent: TaskDates
) {
  const bounds = subtaskBounds(parent);
  const moved = blocks.map((block) =>
    block.workedMinutes === null
      ? { ...block, startDate: clampSubtaskDate(block.startDate, bounds) }
      : block
  );
  return {
    dueDate: clampSubtaskDate(dueDate, bounds),
    startDate: clampSubtaskDate(startDate, bounds),
    ...blockSchedule(moved),
  };
}

export function isSubtaskInsideParent(
  { blocks, dueDate, startDate }: TaskDates,
  parent: TaskDates
): boolean {
  const bounds = subtaskBounds(parent);
  const starts =
    blocks.length > 0
      ? blocks
          .filter((block) => block.workedMinutes === null)
          .map((block) => block.startDate)
      : [startDate];
  return [dueDate, ...starts].every(
    (date) => date === null || date.equals(clampSubtaskDate(date, bounds))
  );
}
