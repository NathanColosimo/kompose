import type {
  TaskSelectDecoded,
  TaskUpdateDecoded,
} from "@kompose/api/routers/task/contract";
import type { SubtaskSchedule } from "@kompose/api/routers/task/subtasks";
import { isSubtaskInsideParent } from "@kompose/api/routers/task/subtasks";
import { Temporal } from "temporal-polyfill";
import { formatDuration, formatScheduledAt } from "./temporal-utils";

/**
 * Subtasks as the apps read them from the `tasks.list` cache, and what both
 * apps say about them. The rules are the server's, from
 * `@kompose/api/routers/task/subtasks`; see "Subtasks" in documents/state.md.
 */

/** A task's subtasks, in their order: as set, then as added. */
export function subtasksOf(
  tasks: readonly TaskSelectDecoded[],
  parentId: string
): TaskSelectDecoded[] {
  return tasks
    .filter((task) => task.parentTaskId === parentId)
    .sort(
      (a, b) =>
        a.subtaskPosition - b.subtaskPosition ||
        Temporal.Instant.compare(a.createdAt, b.createdAt)
    );
}

const SHORT_DATE = { day: "numeric", month: "short" } as const;

/**
 * Null when `schedule` fits inside `parent`, or why not: "Outside English
 * project 4 range: start Dec 10 - due Dec 20", naming only the ends it has.
 */
export function outsideParent(
  schedule: SubtaskSchedule,
  parent: Pick<TaskSelectDecoded, "dueDate" | "startDate" | "title">
): string | null {
  if (isSubtaskInsideParent(schedule, parent)) {
    return null;
  }
  const ends = [
    parent.startDate &&
      `start ${parent.startDate.toLocaleString(undefined, SHORT_DATE)}`,
    parent.dueDate &&
      `due ${parent.dueDate.toLocaleString(undefined, SHORT_DATE)}`,
  ].filter(Boolean);
  return `Outside ${parent.title || "its parent"} range: ${ends.join(" - ")}`;
}

/**
 * Where a subtask added to `parent` starts: with the parent, or, for a
 * parent without a start date, today while today is inside its range and
 * its due date after. Nowhere for a parent that starts after its due date,
 * where no day is inside.
 */
export function newSubtaskStartDate(
  parent: Pick<TaskSelectDecoded, "dueDate" | "startDate">,
  today: Temporal.PlainDate
): Temporal.PlainDate | null {
  if (parent.startDate) {
    return parent.dueDate &&
      Temporal.PlainDate.compare(parent.startDate, parent.dueDate) > 0
      ? null
      : parent.startDate;
  }
  return parent.dueDate && Temporal.PlainDate.compare(today, parent.dueDate) > 0
    ? parent.dueDate
    : today;
}

/**
 * "30m of 2h 30m done": the length of `task` and its subtasks together, and
 * of the ones done. A task counts in full once it's done, and not before.
 */
export function subtaskTotals(
  task: Pick<TaskSelectDecoded, "durationMinutes" | "status">,
  subtasks: readonly Pick<TaskSelectDecoded, "durationMinutes" | "status">[]
): string {
  let done = 0;
  let total = 0;
  for (const { durationMinutes, status } of [task, ...subtasks]) {
    total += durationMinutes;
    if (status === "done") {
      done += durationMinutes;
    }
  }
  return `${formatDuration(done)} of ${formatDuration(total)} done`;
}

/**
 * Why the server would refuse `changes` to task `id`'s dates, for the editors
 * to show before saving: a subtask leaving its parent, or a parent starting
 * after its due date while it has dated subtasks, which leaves them nowhere
 * to go. Null when neither, or when the parent isn't loaded (the server still
 * checks).
 */
export function scheduleProblem(
  tasks: readonly TaskSelectDecoded[],
  id: string,
  changes: Pick<
    TaskUpdateDecoded,
    "dueDate" | "durationMinutes" | "startDate" | "startTime"
  >
): string | null {
  const task = tasks.find((candidate) => candidate.id === id);
  if (!task) {
    return null;
  }
  const schedule = {
    dueDate: changes.dueDate === undefined ? task.dueDate : changes.dueDate,
    durationMinutes: changes.durationMinutes ?? task.durationMinutes,
    startDate:
      changes.startDate === undefined ? task.startDate : changes.startDate,
    startTime:
      changes.startTime === undefined ? task.startTime : changes.startTime,
  };
  const parent = tasks.find((candidate) => candidate.id === task.parentTaskId);
  if (parent) {
    return outsideParent(schedule, parent);
  }
  const { dueDate, startDate } = schedule;
  const reversed =
    startDate && dueDate && Temporal.PlainDate.compare(startDate, dueDate) > 0;
  return reversed &&
    subtasksOf(tasks, id).some(
      (subtask) => !isSubtaskInsideParent(subtask, schedule)
    )
    ? "A task with dated subtasks can't start after its due date."
    : null;
}

/** "Today 9:00 AM", "Dec 12" or "Due Dec 14": when a subtask is planned. */
export function subtaskWhen(
  task: Pick<TaskSelectDecoded, "dueDate" | "startDate" | "startTime">,
  today: Temporal.PlainDate,
  timeZone: string
): string | null {
  if (task.startDate && task.startTime) {
    return formatScheduledAt(
      task.startDate.toZonedDateTime({ plainTime: task.startTime, timeZone }),
      today
    );
  }
  if (task.startDate) {
    return task.startDate.toLocaleString(undefined, SHORT_DATE);
  }
  if (task.dueDate) {
    return `Due ${task.dueDate.toLocaleString(undefined, SHORT_DATE)}`;
  }
  return null;
}

function subtasksWord(count: number) {
  return count === 1 ? "subtask" : "subtasks";
}

/** `taskCount` tasks are being finished, with `openCount` subtasks still open. */
export function finishSubtasksQuestion(openCount: number, taskCount = 1) {
  const word = subtasksWord(openCount);
  const stay = openCount === 1 ? "stays" : "stay";
  return {
    message:
      taskCount === 1
        ? `Otherwise only this task is marked done, and its ${word} ${stay} open.`
        : `Otherwise only the selected tasks are marked done, and their ${word} ${stay} open.`,
    title: `Also finish ${openCount} open ${word}?`,
  };
}

/**
 * "Move 2 subtasks inside?", naming them: "Outline, Call teacher and 1
 * more". Hermes has no `Intl.ListFormat`.
 */
export function moveSubtasksQuestion(subtasks: readonly { title: string }[]) {
  const word = subtasksWord(subtasks.length);
  const titles = subtasks.map((subtask) => subtask.title || "(No title)");
  let named = titles.at(-1) ?? "";
  if (titles.length > 3) {
    named = `${titles.slice(0, 2).join(", ")} and ${titles.length - 2} more`;
  } else if (titles.length > 1) {
    named = `${titles.slice(0, -1).join(", ")} and ${named}`;
  }
  return {
    message: `The new dates leave ${named} outside them. Moving keeps each one's time and length where it can.`,
    move: `Move ${word}`,
    title: `Move ${subtasks.length} ${word} inside?`,
  };
}

/** "Its 3 subtasks go with it. ", before a delete's "This can't be undone." */
export function subtasksGoing(count: number, taskCount = 1): string {
  if (count === 0) {
    return "";
  }
  if (taskCount > 1) {
    return count === 1
      ? "Their 1 subtask goes with them. "
      : `Their ${count} subtasks go with them. `;
  }
  return count === 1
    ? "Its subtask goes with it. "
    : `Its ${count} subtasks go with it. `;
}
