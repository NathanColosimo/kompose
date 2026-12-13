import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { formatScheduledAt } from "@kompose/state/temporal-utils";
import type { Temporal } from "temporal-polyfill";
import { formatShortDate } from "@/lib/time-format";

/**
 * What the app says about subtasks: the questions a parent's changes ask,
 * in the web's words (`TaskQuestionContent`), and what finishing or
 * deleting a parent takes with it.
 */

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
    return formatShortDate(task.startDate);
  }
  if (task.dueDate) {
    return `Due ${formatShortDate(task.dueDate)}`;
  }
  return null;
}

function subtasksWord(count: number) {
  return count === 1 ? "subtask" : "subtasks";
}

/** "Outline, Call teacher and 1 more". Hermes has no `Intl.ListFormat`. */
function namedSubtasks(subtasks: readonly { title: string }[]): string {
  const titles = subtasks.map((subtask) => subtask.title || "(No title)");
  if (titles.length > 3) {
    return `${titles.slice(0, 2).join(", ")} and ${titles.length - 2} more`;
  }
  const last = titles.pop() ?? "";
  return titles.length > 0 ? `${titles.join(", ")} and ${last}` : last;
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

export function moveSubtasksQuestion(subtasks: readonly { title: string }[]) {
  const word = subtasksWord(subtasks.length);
  return {
    message: `The new dates leave ${namedSubtasks(subtasks)} outside them. Moving keeps each one's time and length where it can.`,
    move: `Move ${word}`,
    title: `Move ${subtasks.length} ${word} inside?`,
  };
}

/** "Its 3 subtasks go with it. ", before "This can't be undone." */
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

/** The subtasks that go with `deleting`, not counting any of them. */
export function subtasksDeletedWith(
  tasks: readonly TaskSelectDecoded[],
  deleting: readonly Pick<TaskSelectDecoded, "id">[]
): number {
  const ids = new Set(deleting.map((task) => task.id));
  return tasks.filter(
    (task) =>
      task.parentTaskId !== null &&
      ids.has(task.parentTaskId) &&
      !ids.has(task.id)
  ).length;
}

/**
 * The open subtasks of each of `finishing` that aren't being finished
 * themselves, by parent. Only parents with any are in it.
 */
export function openSubtasksOf(
  tasks: readonly TaskSelectDecoded[],
  finishing: readonly Pick<TaskSelectDecoded, "id">[]
): Map<string, TaskSelectDecoded[]> {
  const ids = new Set(finishing.map((task) => task.id));
  const open = new Map<string, TaskSelectDecoded[]>();
  for (const task of tasks) {
    const parentId = task.parentTaskId;
    if (
      parentId === null ||
      !ids.has(parentId) ||
      ids.has(task.id) ||
      task.status === "done"
    ) {
      continue;
    }
    open.set(parentId, [...(open.get(parentId) ?? []), task]);
  }
  return open;
}

/** A task being marked done, and the subtasks its write finishes with it. */
export interface Completion {
  /** Sent only once the question has been answered. */
  completeOpenSubtasks?: boolean;
  subtasks: TaskSelectDecoded[];
  task: TaskSelectDecoded;
}

/**
 * Completions for `finishing`, once whether to finish their `open`
 * subtasks too is answered: `all`, or null when nothing was asked.
 */
export function completionsFor(
  finishing: readonly TaskSelectDecoded[],
  open: ReadonlyMap<string, TaskSelectDecoded[]>,
  all: boolean | null
): Completion[] {
  return finishing.map((task) => {
    const subtasks = open.get(task.id);
    if (all === null || !subtasks) {
      return { subtasks: [], task };
    }
    return {
      completeOpenSubtasks: all,
      subtasks: all ? subtasks : [],
      task,
    };
  });
}

/** The Undo notice's words: "Completed “Outline”", "Completed 3 tasks and 2 subtasks". */
export function completedMessage(completions: readonly Completion[]): string {
  const [first] = completions;
  const subtaskCount = completions.reduce(
    (count, completion) => count + completion.subtasks.length,
    0
  );
  const tasks =
    completions.length === 1 && first
      ? `“${first.task.title}”`
      : `${completions.length} tasks`;
  if (subtaskCount === 0) {
    return `Completed ${tasks}`;
  }
  return `Completed ${tasks} and ${subtaskCount} ${subtasksWord(subtaskCount)}`;
}
