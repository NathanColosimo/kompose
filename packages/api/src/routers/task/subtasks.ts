import { Temporal } from "temporal-polyfill";

/**
 * Subtask rules the server enforces on every write and the apps check before
 * saving. See "Subtasks" in documents/state.md.
 */

/** The dates a subtask must keep inside. A null end doesn't bound. */
export interface ParentDates {
  dueDate: Temporal.PlainDate | null;
  startDate: Temporal.PlainDate | null;
}

export interface SubtaskSchedule {
  dueDate: Temporal.PlainDate | null;
  durationMinutes: number;
  startDate: Temporal.PlainDate | null;
  startTime: Temporal.PlainTime | null;
}

export type SubtaskNestingError =
  "hasSubtasks" | "ownParent" | "parentIsSubtask" | "recurring";

/**
 * Why `task` can't be a subtask of `parent`, or null when it can. Subtasks
 * are one level deep, and neither side may repeat. `task.id` is unset for a
 * task not yet created.
 */
export function subtaskNestingError(
  task: { hasSubtasks: boolean; id?: string; recurring: boolean },
  parent: {
    id: string;
    parentTaskId: string | null;
    seriesMasterId: string | null;
  }
): SubtaskNestingError | null {
  if (task.id === parent.id) {
    return "ownParent";
  }
  if (parent.parentTaskId !== null) {
    return "parentIsSubtask";
  }
  if (task.hasSubtasks) {
    return "hasSubtasks";
  }
  if (task.recurring || parent.seriesMasterId !== null) {
    return "recurring";
  }
  return null;
}

function clampDate(
  date: Temporal.PlainDate,
  { dueDate, startDate }: ParentDates
): Temporal.PlainDate {
  if (startDate && Temporal.PlainDate.compare(date, startDate) < 0) {
    return startDate;
  }
  if (dueDate && Temporal.PlainDate.compare(date, dueDate) > 0) {
    return dueDate;
  }
  return date;
}

/**
 * How many minutes a timed block runs past midnight after `dueDate`; zero or
 * less when it ends by then. Counted in wall-clock time: the server has no
 * time zone, so the apps mustn't apply one either, or the two would disagree
 * on a night the clocks change.
 */
function minutesPastDueDay(
  block: {
    durationMinutes: number;
    startDate: Temporal.PlainDate;
    startTime: Temporal.PlainTime;
  },
  dueDate: Temporal.PlainDate
): number {
  return dueDate
    .add({ days: 1 })
    .toPlainDateTime()
    .until(
      block.startDate
        .toPlainDateTime(block.startTime)
        .add({ minutes: block.durationMinutes }),
      { largestUnit: "minutes" }
    )
    .total({ unit: "minutes" });
}

/**
 * Whether the subtask's start and due dates each fall inside the parent's
 * range, inclusive, and a timed block (start date + time + duration) ends by
 * midnight after the parent's due day. Unset dates always fit.
 */
export function isSubtaskInsideParent(
  subtask: SubtaskSchedule,
  parent: ParentDates
): boolean {
  const { dueDate, durationMinutes, startDate, startTime } = subtask;
  const datesInside = [startDate, dueDate].every(
    (date) => date === null || clampDate(date, parent).equals(date)
  );
  if (!datesInside) {
    return false;
  }
  if (!(startDate && startTime && parent.dueDate)) {
    return true;
  }
  return (
    minutesPastDueDay(
      { durationMinutes, startDate, startTime },
      parent.dueDate
    ) <= 0
  );
}

/**
 * The schedule "Move subtasks inside" gives a subtask. For a parent that
 * doesn't start after its due date, it then passes `isSubtaskInsideParent`:
 *
 * 1. Its start and due dates each move to the nearest day of the parent's
 *    range. A date already inside, or unset, stays.
 * 2. A timed block keeps its start time and duration. If it would end after
 *    the parent's due day, its start date moves back by the fewest whole days
 *    that make it end by midnight, but not before the parent's start date.
 * 3. A block still too long, which needs more days than the parent has, is
 *    cut to end at midnight after the parent's due day.
 */
export function moveSubtaskInsideParent(
  subtask: SubtaskSchedule,
  parent: ParentDates
): SubtaskSchedule {
  const dueDate = subtask.dueDate && clampDate(subtask.dueDate, parent);
  const startDate = subtask.startDate && clampDate(subtask.startDate, parent);
  const moved = { ...subtask, dueDate, startDate };
  const { startTime, durationMinutes } = subtask;
  if (!(startDate && startTime && parent.dueDate)) {
    return moved;
  }
  const minutesOver = minutesPastDueDay(
    { durationMinutes, startDate, startTime },
    parent.dueDate
  );
  if (minutesOver <= 0) {
    return moved;
  }
  const earlierStart = startDate.subtract({
    days: Math.ceil(minutesOver / (24 * 60)),
  });
  if (
    !parent.startDate ||
    Temporal.PlainDate.compare(earlierStart, parent.startDate) >= 0
  ) {
    return { ...moved, startDate: earlierStart };
  }
  const minutesOverFromFirstDay = minutesPastDueDay(
    { durationMinutes, startDate: parent.startDate, startTime },
    parent.dueDate
  );
  return {
    ...moved,
    durationMinutes: durationMinutes - Math.ceil(minutesOverFromFirstDay),
    startDate: parent.startDate,
  };
}
