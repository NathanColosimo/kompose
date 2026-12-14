import type {
  TaskSelectDecoded,
  TaskUpdateDecoded,
} from "@kompose/api/routers/task/contract";
import { isSubtaskInsideParent } from "@kompose/api/routers/task/subtasks";
import { Temporal } from "temporal-polyfill";
import { formatScheduledAt } from "./temporal-utils";

/**
 * Subtasks as the apps read them from the `tasks.list` cache, and what both
 * apps say about them. The rules are the server's, from
 * `@kompose/api/routers/task/subtasks`; see "Subtasks" in documents/state.md.
 */

/** A task's subtasks, in the order they were added. */
export function subtasksOf(
  tasks: readonly TaskSelectDecoded[],
  parentId: string
): TaskSelectDecoded[] {
  return tasks
    .filter((task) => task.parentTaskId === parentId)
    .sort((a, b) => Temporal.Instant.compare(a.createdAt, b.createdAt));
}

const SHORT_DATE = { day: "numeric", month: "short" } as const;

/**
 * "Outside English project 4 (Dec 10 – Dec 20)", "(from Dec 10)" or
 * "(until Dec 20)". Each end on its own: the phone's Hermes has no
 * `formatRange`.
 */
export function outsideParentMessage({
  dueDate,
  startDate,
  title,
}: Pick<TaskSelectDecoded, "dueDate" | "startDate" | "title">): string {
  const name = title || "its parent";
  const start = startDate?.toLocaleString(undefined, SHORT_DATE);
  const due = dueDate?.toLocaleString(undefined, SHORT_DATE);
  if (start && due) {
    return `Outside ${name} (${start} – ${due})`;
  }
  return start
    ? `Outside ${name} (from ${start})`
    : `Outside ${name} (until ${due})`;
}

/**
 * The parent that `changes` to task `id` would put it outside of, or null
 * when they keep it inside, it isn't a subtask, or the parent isn't loaded
 * (the server still checks).
 */
export function parentLeftBy(
  tasks: readonly TaskSelectDecoded[],
  id: string,
  changes: Pick<
    TaskUpdateDecoded,
    "dueDate" | "durationMinutes" | "startDate" | "startTime"
  >
): TaskSelectDecoded | null {
  const task = tasks.find((candidate) => candidate.id === id);
  const parent = tasks.find((candidate) => candidate.id === task?.parentTaskId);
  if (!(task && parent)) {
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
  return isSubtaskInsideParent(schedule, parent) ? null : parent;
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
export function finishSubtasksQuestion({
  openCount,
  taskCount,
}: {
  openCount: number;
  taskCount: number;
}) {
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
    return `Their ${count} ${subtasksWord(count)} go with them. `;
  }
  return count === 1
    ? "Its subtask goes with it. "
    : `Its ${count} subtasks go with it. `;
}
