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
function outsideParentMessage({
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
    return isSubtaskInsideParent(schedule, parent)
      ? null
      : outsideParentMessage(parent);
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

/** Asked when a task is marked done with `openCount` subtasks still open. */
export function finishSubtasksQuestion(openCount: number) {
  const word = subtasksWord(openCount);
  const stay = openCount === 1 ? "stays" : "stay";
  return {
    message: `Otherwise only this task is marked done, and its ${word} ${stay} open.`,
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
export function subtasksGoing(count: number): string {
  if (count === 0) {
    return "";
  }
  return count === 1
    ? "Its subtask goes with it. "
    : `Its ${count} subtasks go with it. `;
}
