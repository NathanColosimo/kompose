import type { Task } from "@kompose/api/routers/task/contract";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
} from "@kompose/api/routers/task/subtasks";
import type { Event, EventChanges } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import { errorMessage } from "./errors";
import { keepUnchanged } from "./keep-unchanged";
import type { TaskUpdateVariables } from "./subtasks";
import { changedFields } from "./task-edits";
import { formatDayLabel, formatDuration } from "./temporal-utils";

export interface UndoNotice {
  detail?: string;
  /** Says where something went, so it shows after an editor's Save too. */
  isMove?: boolean;
  /** "Moved “Buy milk” to tomorrow" */
  message: string;
  /** Unset where it's been undone, or can't be. */
  undo?: () => void;
}

type Words = Omit<UndoNotice, "undo">;

/** One task an action changed, or deleted. */
export interface ChangedTask {
  after: Task | null;
  before: Task;
  /** The other days of the series one was deleted from. */
  otherDays?: readonly Task[];
}

/** What one press of Undo takes back, in the order it was done. */
export interface UndoStep {
  changed: readonly ChangedTask[];
  id: string;
}

/** What an action can change. An undo can't put back what a repeat replaces. */
function undoable(task: Task) {
  const {
    completedAt,
    description,
    dueDate,
    durationMinutes,
    links,
    startDate,
    startTime,
    status,
    tags,
    title,
  } = task;
  return {
    completedAt,
    description,
    dueDate,
    durationMinutes,
    links,
    startDate,
    startTime,
    status,
    // Sorted: the order they come in says nothing.
    tagIds: tags.map(({ id }) => id).sort(),
    title,
  };
}

const isChanged = (before: Task, after: Task | null) =>
  !after ||
  Object.keys(changedFields(undoable(before), undoable(after))).length > 0;

/**
 * Done in an editor also saves what was edited there, and can move subtasks.
 * Its notice names only the tick, so the edits count as done before it.
 */
export function changedTasks(before: readonly Task[], after: readonly Task[]) {
  const are = new Map(after.map((task) => [task.id, task]));
  const isTick = before.some(
    ({ id, status }) => (are.get(id)?.status ?? status) !== status
  );
  const edits: ChangedTask[] = [];
  const ticks: ChangedTask[] = [];
  for (const old of before) {
    const task = are.get(old.id) ?? null;
    if (task === old) {
      continue;
    }
    const { completedAt, status, updatedAt } = old;
    const edited =
      isTick && task ? { ...task, completedAt, status, updatedAt } : task;
    if (isChanged(old, edited)) {
      const series = !edited && old.seriesMasterId;
      const otherDays = series
        ? before.filter(
            ({ id, seriesMasterId }) =>
              seriesMasterId === series && id !== old.id
          )
        : [];
      edits.push({ after: edited, before: old, otherDays });
    }
    if (edited && isChanged(edited, task)) {
      ticks.push({ after: task, before: edited });
    }
  }
  return { edits, ticks };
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

/** "tomorrow at 3:00 PM" */
function whenLabel(
  date: Temporal.PlainDate,
  time: Temporal.PlainTime | null,
  today: Temporal.PlainDate
) {
  const clock = time ? ` at ${time.toLocaleString(undefined, CLOCK)}` : "";
  return dayLabel(date, today) + clock;
}

/** A long title is cut, or a notice's end would be, which says where it went. */
export function quoted(title: string | null | undefined) {
  const letters = [...(title || "(No title)")];
  return letters.length > 30
    ? `“${letters.slice(0, 29).join("").trimEnd()}…”`
    : `“${letters.join("")}”`;
}

/** Two long titles can be the same once they're cut. */
function describeRename(before: string | null | undefined, after: string) {
  const old = quoted(before);
  return {
    message: old === after ? `Renamed ${after}` : `Renamed ${old} to ${after}`,
  };
}

/** The tags `task` has and `other` hasn't. */
function tagsOnlyOn(task: Task, other: Task) {
  return task.tags
    .filter(({ id }) => !other.tags.some((tag) => tag.id === id))
    .map(({ name }) => quoted(name))
    .join(", ");
}

/** Whether any of the fields holds what was typed. */
export const holdWords = (fields: string[]) =>
  fields.some((field) => ["description", "links", "title"].includes(field));

/** What only an editor changes, or changes at once. */
const isEdit = (fields: string[]) =>
  holdWords(fields) ||
  fields.join() === "dueDate" ||
  (fields.length > 1 && fields.includes("tagIds"));

const endOf = ({ durationMinutes, startDate, startTime }: Task) =>
  startDate
    ?.toPlainDateTime(startTime ?? undefined)
    .add({ minutes: durationMinutes })
    .toString();

/** What was done to `what`: “Trip”, or 4 tasks. */
function describeChange(
  { after, before }: ChangedTask,
  what: string,
  today: Temporal.PlainDate
): Words {
  if (!after) {
    return {
      detail:
        before.seriesMasterId && before.startDate
          ? "Only this occurrence"
          : undefined,
      message: `Deleted ${what}`,
    };
  }
  if (after.status !== before.status) {
    return {
      message:
        after.status === "done"
          ? `Completed ${what}`
          : `Marked ${what} as not done`,
    };
  }
  const changes = Object.keys(changedFields(undoable(before), undoable(after)));
  // A block pulled by its top edge starts at another time, but only got longer.
  if (
    (changes.includes("startDate") || changes.includes("startTime")) &&
    endOf(after) !== endOf(before)
  ) {
    return describeMove(after, what, isEdit(changes), today);
  }
  if (changes.join() === "title") {
    return describeRename(before.title, what);
  }
  if (isEdit(changes)) {
    return { message: `Edited ${what}` };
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
  return { message: `Edited ${what}` };
}

function describeMove(
  after: Task,
  what: string,
  isEdited: boolean,
  today: Temporal.PlainDate
): Words {
  const { dueDate, startDate, startTime } = after;
  const where = startDate
    ? whenLabel(startDate, startTime, today)
    : "the Inbox";
  // An overdue task stays there whatever day it's planned for.
  const isStillToday =
    after.status !== "done" &&
    dueDate &&
    today.until(dueDate).sign < 0 &&
    !startDate?.equals(today);
  return {
    detail: isStillToday
      ? `Still in Today: it was due ${dayLabel(dueDate, today)}`
      : undefined,
    isMove: true,
    message: isEdited
      ? `Saved ${what} ${startDate ? "for" : "to"} ${where}`
      : `Moved ${what} to ${where}`,
  };
}

/** The notice of an undo that wasn't saved, in place of "Undone: …". */
export function undoFailure({ message }: Words, error: Error): Words {
  return { detail: errorMessage(error), message: `Couldn't undo: ${message}` };
}

/** The step of a save or a delete that can't be taken back. */
export function lastingStep(
  id: string,
  title: string | null | undefined,
  what: "Adding" | "Deleting" | "Saving" = "Saving"
) {
  return {
    id,
    isQuiet: true,
    message: `${what} ${quoted(title)} can't be undone`,
  };
}

/** What an action did, for its notice. */
export function describeAction(
  changed: readonly ChangedTask[],
  today: Temporal.PlainDate
): Words {
  const all = perTask(changed);
  const ids = new Set(all.map(({ before }) => before.id));
  const tasks = all.filter(
    ({ before }) => !(before.parentTaskId && ids.has(before.parentTaskId))
  );
  const [only] = tasks.length === 1 ? tasks : [];
  const what = only
    ? quoted((only.after ?? only.before).title)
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
    isMove: first?.isMove,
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
    const given = undoable(after);
    const old = changedFields(given, undoable(before));
    // By value: the server sends a link's fields in another order.
    const kept = now && (keepUnchanged(given, undoable(now)) as typeof given);
    if (
      !kept ||
      (Object.keys(old) as (keyof typeof given)[]).some(
        // The server stamps its own `completedAt`, a moment after the app.
        (key) => key !== "completedAt" && kept[key] !== given[key]
      ) ||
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
 * Whether the days of a series are as they were when one was deleted, or it
 * would come back beside those that took its place. Ticks don't count.
 */
function isSeriesUnchanged(
  { otherDays = [] }: ChangedTask,
  { changed }: UndoStep,
  tasks: readonly Task[]
) {
  const now = new Map(tasks.map((task) => [task.id, task]));
  return otherDays.every((day) => {
    const { completedAt, status } = now.get(day.id) ?? day;
    return (
      changed.some(({ before }) => before.id === day.id) ||
      !isChanged({ ...day, completedAt, status }, now.get(day.id) ?? null)
    );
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
  return step.changed.flatMap((each) => {
    const { after, before } = each;
    if (
      after ||
      tasks.some(({ id }) => id === before.id) ||
      !isSeriesUnchanged(each, step, tasks)
    ) {
      return [];
    }
    // Its parent can have other dates since, and has to hold it.
    const parent = tasks.find(({ id }) => id === before.parentTaskId);
    const dates = parent && moveSubtaskInsideParent(before, parent);
    return [{ ...each, before: { ...before, ...dates } }];
  });
}

/** Whether an add's tasks are as it made them, without a new day or subtask. */
export function areAsAdded(added: readonly Task[], tasks: readonly Task[]) {
  return !tasks.some((task) => {
    const old = added.find(({ id }) => id === task.id);
    return old
      ? isChanged(old, task)
      : added.some(({ id }) =>
          [task.parentTaskId, task.seriesMasterId].includes(id)
        );
  });
}

/** Undefined for an all-day event. */
function lengthInMinutes({ end, start }: Event) {
  return start.dateTime && end.dateTime
    ? (Date.parse(end.dateTime) - Date.parse(start.dateTime)) / 60_000
    : undefined;
}

/** Google can send a time back in another form than it was given. */
const pointOf = ({ date, dateTime }: Event["start"]) =>
  dateTime ? Date.parse(dateTime) : date;

/** What a save did to an event in the calendar, for its notice. */
export function describeEventChange(
  {
    after,
    before,
    changes: { end: _end, start: newStart, ...words },
  }: { after: Event; before: Event; changes: EventChanges },
  today: Temporal.PlainDate,
  timeZone: string
): Words {
  const what = quoted(after.summary);
  const changed = Object.keys(words);
  const isMove =
    pointOf(after.start) !== pointOf(before.start) &&
    pointOf(after.end) !== pointOf(before.end);
  if (changed.join() === "summary" && !newStart) {
    return describeRename(before.summary, what);
  }
  if (changed.length > 0 && !isMove) {
    return { message: `Edited ${what}` };
  }
  const length = lengthInMinutes(after);
  const oldLength = lengthInMinutes(before);
  if (length && oldLength && length !== oldLength && !isMove) {
    return { message: `Made ${what} ${formatDuration(length)} long` };
  }
  const { date, dateTime } = after.start;
  const start = dateTime
    ? Temporal.Instant.from(dateTime).toZonedDateTimeISO(timeZone)
    : null;
  const day = start?.toPlainDate() ?? Temporal.PlainDate.from(date ?? "");
  const when = whenLabel(day, start?.toPlainTime() ?? null, today);
  return {
    isMove,
    message:
      changed.length > 0
        ? `Saved ${what} for ${when}`
        : `Moved ${what} to ${when}`,
  };
}

/** A repeat makes other events, and a video call can't be made again. */
export function canPutBack({ conferenceData, recurrence }: EventChanges) {
  return conferenceData === undefined && recurrence === undefined;
}

/** What puts back the fields in `changes`. */
export function changesBack(
  { colorId, description, end, location, start, summary }: Event,
  changes: EventChanges
): EventChanges {
  const old = {
    colorId: colorId ?? null,
    description: description ?? null,
    end,
    location: location ?? null,
    start,
    summary: summary ?? null,
  };
  return Object.fromEntries(
    Object.entries(old).filter(([field]) => field in changes)
  );
}

/** Whether what a save changed in an event is still as `saved` has it. */
export function hasStill(event: Event, saved: Event, changes: EventChanges) {
  const values = (from: Event) => {
    const { end, start, ...words } = changesBack(from, changes);
    return JSON.stringify([
      words,
      start && pointOf(start),
      end && pointOf(end),
    ]);
  };
  return values(event) === values(saved);
}
