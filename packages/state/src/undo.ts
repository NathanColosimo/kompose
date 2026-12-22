import type { Task } from "@kompose/api/routers/task/contract";
import { isSubtaskInsideParent } from "@kompose/api/routers/task/subtasks";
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

/** One task an action changed. */
export interface ChangedTask {
  after: Task;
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
  const were = new Map(before.map((task) => [task.id, task]));
  const isTick = after.some(
    ({ id, status }) => (were.get(id)?.status ?? status) !== status
  );
  return after.flatMap((task) => {
    const old = were.get(task.id);
    if (!old || old === task) {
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
    byId.set(after.id, { after, before: byId.get(after.id)?.before ?? before });
  }
  return [...byId.values()].sort(
    (a, b) =>
      Number(a.after.parentTaskId !== null) -
      Number(b.after.parentTaskId !== null)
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

/** What was done to `what`: “Trip”, or 4 tasks. */
function describeChange(
  { after, before }: ChangedTask,
  what: string,
  today: Temporal.PlainDate
): Words {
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
  // An overdue task stays there whatever day it's planned for.
  const isStillToday =
    after.status !== "done" &&
    dueDate &&
    today.until(dueDate).sign < 0 &&
    !startDate?.equals(today);
  const clock = startTime
    ? ` at ${startTime.toLocaleString(undefined, CLOCK)}`
    : "";
  return {
    detail: isStillToday
      ? `Still in Today: it was due ${dayLabel(dueDate, today)}`
      : undefined,
    message: `Moved ${what} to ${startDate ? dayLabel(startDate, today) + clock : "the Inbox"}`,
  };
}

/** What an action did, for its notice. */
export function describeAction(
  changed: readonly ChangedTask[],
  today: Temporal.PlainDate
): Words {
  const all = perTask(changed);
  const ids = new Set(all.map(({ after }) => after.id));
  const tasks = all.filter(
    ({ after }) => !(after.parentTaskId && ids.has(after.parentTaskId))
  );
  const [only] = tasks.length === 1 ? tasks : [];
  const what = only
    ? `“${only.after.title || "(No title)"}”`
    : `${tasks.length} tasks`;
  const [first, ...others] = tasks.map((task) =>
    describeChange(task, what, today)
  );
  const subtasks = all.length - tasks.length;
  const withSubtasks =
    subtasks === 0
      ? undefined
      : `And ${only ? "its" : "their"} ${subtasks === 1 ? "subtask" : `${subtasks} subtasks`}`;
  return {
    detail: (only && first?.detail) ?? withSubtasks,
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
          !step.changed.some((other) => other.after.id === task.id) &&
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
