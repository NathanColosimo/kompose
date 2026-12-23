import type { Task } from "@kompose/api/routers/task/contract";
import { deriveTaskPresentation } from "@kompose/api/routers/task/presentation";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
} from "@kompose/api/routers/task/subtasks";
import type { Temporal } from "temporal-polyfill";
import type { TaskUpdateVariables } from "./subtasks";
import { changedFields } from "./task-edits";
import { formatDayLabel, formatDuration } from "./temporal-utils";

export interface UndoNotice {
  detail?: string;
  /** "Moved “Buy milk” to tomorrow" */
  message: string;
  /** Unset on the notice that it's been undone. */
  undo?: () => void;
}

type Words = Omit<UndoNotice, "undo">;

/** One task an action changed, or deleted. */
export interface ChangedTask {
  after: Task | null;
  before: Task;
}

/** What one press of Undo takes back, in the order it was done. */
export interface UndoStep {
  changed: readonly ChangedTask[];
  id: string;
}

/** What an action can change. Words typed in the same save are never undone. */
function undoable(task: Task) {
  const {
    completedAt,
    dueDate,
    durationMinutes,
    startDate,
    startTime,
    status,
    tags,
  } = task;
  return {
    completedAt,
    dueDate,
    durationMinutes,
    startDate,
    startTime,
    status,
    // Sorted: the order they come in says nothing.
    tagIds: tags.map(({ id }) => id).sort(),
  };
}

/**
 * Done in an editor also saves what was edited there, and can move subtasks.
 * The notice names only the tick, so the rest counts as done before it, and
 * stays.
 */
export function changedTasks(
  before: readonly Task[],
  after: readonly Task[]
): ChangedTask[] {
  const are = new Map(after.map((task) => [task.id, task]));
  const isTick = before.some(
    ({ id, status }) => (are.get(id)?.status ?? status) !== status
  );
  return before.flatMap((old): ChangedTask[] => {
    const task = are.get(old.id);
    if (!task) {
      return [{ after: null, before: old }];
    }
    if (task === old) {
      return [];
    }
    const { completedAt, status, updatedAt } = old;
    const was = isTick ? { ...task, completedAt, status, updatedAt } : old;
    const changes = changedFields(undoable(was), undoable(task));
    return Object.keys(changes).length > 0
      ? [{ after: task, before: was }]
      : [];
  });
}

/** One change for each task, and a task before its subtasks. */
function perTask(changed: readonly ChangedTask[]): ChangedTask[] {
  const byId = new Map<string, ChangedTask>();
  for (const { after, before } of changed) {
    const { id } = before;
    byId.set(id, { after, before: byId.get(id)?.before ?? before });
  }
  return [...byId.values()].sort(
    (a, b) =>
      Number(a.before.parentTaskId !== null) -
      Number(b.before.parentTaskId !== null)
  );
}

const CLOCK = { hour: "numeric", minute: "2-digit" } as const;

function dayLabel(date: Temporal.PlainDate, today: Temporal.PlainDate) {
  const label = formatDayLabel(date, today);
  return Math.abs(today.until(date).days) < 2 ? label.toLowerCase() : label;
}

/** The tags `task` has and `other` hasn't. */
function tagsOnlyOn(task: Task, other: Task) {
  return task.tags
    .filter(({ id }) => !other.tags.some((tag) => tag.id === id))
    .map(({ name }) => `“${name}”`)
    .join(", ");
}

/** What was done to `what`: “Trip”, or 4 tasks if it isn't the only one. */
function describeChange(
  { after, before }: ChangedTask,
  what: string,
  isOnly: boolean,
  now: Temporal.ZonedDateTime
): Words & { isDueToday?: boolean } {
  if (!after) {
    return { message: `Deleted ${what}` };
  }
  if (after.status !== before.status) {
    return {
      message:
        after.status === "done"
          ? `Completed ${what}`
          : `Marked ${what} as not done`,
    };
  }
  if (after.durationMinutes !== before.durationMinutes) {
    return {
      message: `Made ${what} ${formatDuration(after.durationMinutes)} long`,
    };
  }
  const added = tagsOnlyOn(after, before);
  const removed = tagsOnlyOn(before, after);
  if (added && removed) {
    return { message: `Changed the tags of ${what}` };
  }
  if (added || removed) {
    return {
      message: added
        ? `Added ${added} to ${what}`
        : `Removed ${removed} from ${what}`,
    };
  }
  const { dueDate, startDate, startTime } = after;
  const today = now.toPlainDate();
  const isStillOverdue = [before, after].every(
    (task) =>
      deriveTaskPresentation(task, { now, timeZone: now.timeZoneId, today })
        .section === "overdue"
  );
  // Today lists it for that, whatever day it's planned for.
  const isDueToday =
    after.status !== "done" &&
    dueDate !== null &&
    dueDate.equals(today) &&
    !startDate?.equals(today);
  let detail: string | undefined;
  if (isStillOverdue) {
    detail =
      dueDate && today.until(dueDate).sign < 0
        ? `Still overdue: it was due ${dayLabel(dueDate, today)}`
        : "Still overdue: its time is over";
  } else if (isDueToday) {
    detail = "Still in Today: it's due today";
  }
  // Several keep each their own.
  const clock =
    isOnly && startTime
      ? ` at ${startTime.toLocaleString(undefined, CLOCK)}`
      : "";
  return {
    detail,
    isDueToday,
    message: `Moved ${what} to ${startDate ? dayLabel(startDate, today) + clock : "the Inbox"}`,
  };
}

/** What an action did, for its notice. */
export function describeAction(
  changed: readonly ChangedTask[],
  now: Temporal.ZonedDateTime
): Words {
  const all = perTask(changed);
  const ids = new Set(all.map(({ before }) => before.id));
  const tasks = all.filter(
    ({ before }) => !(before.parentTaskId && ids.has(before.parentTaskId))
  );
  const [only] = tasks.length === 1 ? tasks : [];
  const what = only
    ? `“${(only.after ?? only.before).title || "(No title)"}”`
    : `${tasks.length} tasks`;
  const words = tasks.map((task) =>
    describeChange(task, what, Boolean(only), now)
  );
  const [first, ...others] = words;
  const staying = words.filter(({ detail }) => detail).length;
  const dueToday = words.filter(({ isDueToday }) => isDueToday).length;
  const why =
    dueToday === 0
      ? `still overdue: past ${staying === 1 ? "its" : "their"} due date or time`
      : `still in Today: due today${dueToday === staying ? "" : " or overdue"}`;
  const stillThere = staying === 0 ? undefined : `${staying} ${why}`;
  const subtasks = all.length - tasks.length;
  const withSubtasks =
    subtasks === 0
      ? undefined
      : `And ${only ? "its" : "their"} ${subtasks === 1 ? "subtask" : `${subtasks} subtasks`}`;
  return {
    detail: (only ? first?.detail : stillThere) ?? withSubtasks,
    message:
      first && others.every(({ message }) => message === first.message)
        ? first.message
        : `Changed ${what}`,
  };
}

/**
 * The updates that take an action back. Each writes only what the action
 * changed. The task's last update counts as the one before it, so the Inbox
 * lists it where it was. A task that no longer has what the action gave it
 * stays as it is: another device can have changed it since. So does one whose
 * old dates no longer hold a subtask that was planned since.
 */
export function undoUpdates(
  step: UndoStep,
  tasks: readonly Task[]
): TaskUpdateVariables[] {
  return perTask(step.changed).flatMap((each) => {
    const { after, before } = each;
    if (!after) {
      return [];
    }
    const now = tasks.find(({ id }) => id === after.id);
    const old = changedFields(undoable(after), undoable(before));
    const since = now && changedFields(undoable(after), undoable(now));
    // The server stamps its own `completedAt`, a moment after the app.
    if (
      !since ||
      Object.keys(old).some((key) => key !== "completedAt" && key in since) ||
      tasks.some(
        (task) =>
          task.parentTaskId === after.id &&
          !step.changed.some((other) => other.before.id === task.id) &&
          isSubtaskInsideParent(task, now) &&
          !isSubtaskInsideParent(task, { ...now, ...old })
      )
    ) {
      return [];
    }
    return [
      {
        id: after.id,
        moveSubtasksInside: true,
        scope: "this",
        task: { ...old, updatedAt: before.updatedAt },
        undoes: { changed: [each], id: step.id },
      },
    ];
  });
}

/**
 * What a step deleted, for `tasks.restore`. A task is still there if its
 * delete wasn't saved.
 */
export function undoDeletes(
  step: UndoStep,
  tasks: readonly Task[]
): ChangedTask[] {
  return step.changed.flatMap(({ after, before }) => {
    if (after || tasks.some(({ id }) => id === before.id)) {
      return [];
    }
    // Its parent can have other dates since, and has to hold it.
    const parent = tasks.find(({ id }) => id === before.parentTaskId);
    const dates = parent && moveSubtaskInsideParent(before, parent);
    return [{ after, before: { ...before, ...dates } }];
  });
}
