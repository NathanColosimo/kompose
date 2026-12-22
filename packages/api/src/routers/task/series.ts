import type {
  TaskRecurrence,
  TaskSelect,
  TaskUpdate,
  taskTable,
} from "@kompose/db/schema/task";
import { Temporal } from "temporal-polyfill";
import { generateOccurrences } from "../../lib/recurrence";

/**
 * What an edit to a repeating task and those after it does to each of them.
 * No database here, so that the apps can show it before the server answers.
 */

export type TaskInsertRow = typeof taskTable.$inferInsert;

/** An `updatedAt` given here is written as is; without one the column's `$onUpdate` stamps now. */
export type TaskUpdateInput = Omit<TaskUpdate, "createdAt"> & {
  createdAt?: never;
  tagIds?: string[];
};

/** The due date of a day of a series: as far from its start as the first's. */
function getDueDateForOccurrence(params: {
  baseStartDate: Temporal.PlainDate;
  baseDueDate: Temporal.PlainDate | null;
  occurrenceDate: Temporal.PlainDate;
}): Temporal.PlainDate | null {
  // If the series has no due date, keep it unset for all occurrences.
  if (!params.baseDueDate) {
    return null;
  }

  // Preserve the original due-date offset from the series start date.
  const offset = params.baseStartDate.until(params.baseDueDate, {
    largestUnit: "days",
  });

  return params.occurrenceDate.add(offset);
}

/**
 * Compare recurrence objects (undefined treated as null). Postgres returns
 * jsonb keys in its own order, and toggling a weekday in an editor reorders
 * `byDay`, so both are sorted before comparing.
 */
export function isSameRecurrence(
  a: TaskRecurrence | null | undefined,
  b: TaskRecurrence | null | undefined
): boolean {
  const text = (value: TaskRecurrence | null | undefined) => {
    if (!value) {
      return "null";
    }
    const rule =
      value.freq === "WEEKLY"
        ? { ...value, byDay: [...value.byDay].sort() }
        : value;
    return JSON.stringify(rule, Object.keys(rule).sort());
  };
  return text(a) === text(b);
}

/** Remove per-occurrence fields when updating a series in bulk. */
function buildSeriesUpdateBase(input: TaskUpdateInput): TaskUpdate {
  return Object.fromEntries(
    Object.entries(input).filter(
      ([key, value]) =>
        value !== undefined &&
        key !== "startDate" &&
        key !== "dueDate" &&
        key !== "startTime" &&
        key !== "recurrence" &&
        key !== "tagIds" &&
        key !== "completedAt" &&
        key !== "status"
    )
  ) as TaskUpdate;
}

/** Whether two dates or times are the same. `===` would compare the objects. */
const isSame = <T extends { equals: (other: T) => boolean }>(
  a: T | null,
  b: T | null
) => (a && b ? a.equals(b) : a === b);

interface DueDateScaleBase {
  baseDueDate: Temporal.PlainDate | null;
  baseStartDate: Temporal.PlainDate;
}

interface DateScaleContext {
  dueDateScaleBase: DueDateScaleBase | null;
  nextStartDate: Temporal.PlainDate | null;
  shouldClearDueDate: boolean;
  startDateChanged: boolean;
  startDateDelta: Temporal.Duration | null;
}

interface TimeScaleContext {
  nextStartTime: Temporal.PlainTime | null;
  startTimeDelta: Temporal.Duration | null;
  startTimeMode: "none" | "clear" | "set" | "shift";
}

/** Compute date-change context for a series update. */
function getDateScaleContext(
  task: TaskSelect,
  input: TaskUpdate
): DateScaleContext {
  // Base values from the edited occurrence.
  const baseStartDate = task.startDate;
  const baseDueDate = task.dueDate;

  // A field left out keeps the occurrence's value; null clears it.
  const nextStartDate =
    input.startDate === undefined ? baseStartDate : input.startDate;
  const nextDueDate = input.dueDate === undefined ? baseDueDate : input.dueDate;

  const startDateChanged = !isSame(nextStartDate, baseStartDate);
  const dueDateChanged = !isSame(nextDueDate, baseDueDate);

  // Compute a shift delta when the start date changes.
  let startDateDelta: Temporal.Duration | null = null;
  if (startDateChanged && baseStartDate && nextStartDate) {
    startDateDelta = baseStartDate.until(nextStartDate, {
      largestUnit: "days",
    });
  }

  // Decide how to scale due dates for this update.
  let shouldClearDueDate = false;
  let dueDateScaleBase: DueDateScaleBase | null = null;

  if (dueDateChanged && nextDueDate === null) {
    shouldClearDueDate = true;
  } else if (dueDateChanged) {
    if (nextStartDate && nextDueDate) {
      dueDateScaleBase = {
        baseDueDate: nextDueDate,
        baseStartDate: nextStartDate,
      };
    } else if (baseStartDate && nextDueDate) {
      dueDateScaleBase = {
        baseDueDate: nextDueDate,
        baseStartDate,
      };
    }
  } else if (startDateChanged && baseStartDate && baseDueDate) {
    dueDateScaleBase = { baseDueDate, baseStartDate };
  }

  return {
    dueDateScaleBase,
    nextStartDate,
    shouldClearDueDate,
    startDateChanged,
    startDateDelta,
  };
}

/** Compute time-change context for a series update. */
function getTimeScaleContext(
  task: TaskSelect,
  input: TaskUpdate
): TimeScaleContext {
  const baseStartTime = task.startTime;
  const nextStartTime =
    input.startTime === undefined ? baseStartTime : input.startTime;
  const startTimeChanged = !isSame(nextStartTime, baseStartTime);

  // Decide how to apply the time change across the series.
  let startTimeMode: "none" | "clear" | "set" | "shift" = "none";
  if (startTimeChanged) {
    if (nextStartTime) {
      startTimeMode = baseStartTime ? "shift" : "set";
    } else {
      startTimeMode = "clear";
    }
  }

  let startTimeDelta: Temporal.Duration | null = null;
  if (startTimeMode === "shift" && baseStartTime && nextStartTime) {
    startTimeDelta = baseStartTime.until(nextStartTime, {
      largestUnit: "minutes",
    });
  }

  return { nextStartTime, startTimeDelta, startTimeMode };
}

interface SeriesOccurrenceUpdateParams {
  baseUpdate: TaskUpdate;
  dateContext: DateScaleContext;
  seriesTask: TaskSelect;
  timeContext: TimeScaleContext;
}

/** Build a per-occurrence update payload for a scaled series update. */
function buildSeriesOccurrenceUpdate(
  params: SeriesOccurrenceUpdateParams
): TaskUpdate {
  // Start with non-date fields that should apply to all occurrences.
  const update: TaskUpdate = { ...params.baseUpdate };

  // Track the effective start date for this occurrence (post-shift).
  let effectiveStartDate = params.seriesTask.startDate;

  if (params.dateContext.startDateChanged) {
    if (!params.dateContext.nextStartDate) {
      update.startDate = null;
      effectiveStartDate = null;
    } else if (params.dateContext.startDateDelta && effectiveStartDate) {
      const shifted = effectiveStartDate.add(params.dateContext.startDateDelta);
      update.startDate = shifted;
      effectiveStartDate = shifted;
    } else {
      update.startDate = params.dateContext.nextStartDate;
      effectiveStartDate = params.dateContext.nextStartDate;
    }
  }

  // Scale due dates based on the chosen offset strategy.
  if (params.dateContext.shouldClearDueDate) {
    update.dueDate = null;
  } else if (params.dateContext.dueDateScaleBase && effectiveStartDate) {
    update.dueDate = getDueDateForOccurrence({
      baseDueDate: params.dateContext.dueDateScaleBase.baseDueDate,
      baseStartDate: params.dateContext.dueDateScaleBase.baseStartDate,
      occurrenceDate: effectiveStartDate,
    });
  }

  // Scale start times across the series when requested.
  if (params.timeContext.startTimeMode === "clear") {
    update.startTime = null;
  } else if (params.timeContext.startTimeMode === "set") {
    update.startTime = params.timeContext.nextStartTime;
  } else if (
    params.timeContext.startTimeMode === "shift" &&
    params.timeContext.startTimeDelta &&
    params.seriesTask.startTime
  ) {
    update.startTime = params.seriesTask.startTime.add(
      params.timeContext.startTimeDelta
    );
  }

  return update;
}

/** All of a UUIDv7 but its last 32 bits, the only ones that never count up. */
const dayIdStart = (newDaysId: string) => newDaysId.slice(0, 28);

/**
 * The ID of the day a new repeat makes on `date`: `newDaysId` with the date as
 * its last digits. The app and the server both make it, so a day has its ID
 * before the server answers.
 */
export const dayId = (newDaysId: string, date: Temporal.PlainDate) =>
  `${dayIdStart(newDaysId)}${date.toString().replaceAll("-", "")}`;

/** Whether the write with `newDaysId` makes the task: the day with that ID, or a later one. */
export const isMadeWith = (taskId: string, newDaysId: string) =>
  dayIdStart(taskId) === dayIdStart(newDaysId);

/** The lowest and the highest ID that `dayId` can make from `newDaysId`. */
export const dayIdRange = (newDaysId: string): [string, string] => [
  dayIdStart(newDaysId).padEnd(36, "0"),
  dayIdStart(newDaysId).padEnd(36, "f"),
];

/**
 * What an edit that sets a repeat does: the change to `task`, which becomes
 * the series master on the first day, and the days after it. Each field takes
 * the edit's value, else the task's. Due dates keep the edit's start-to-due
 * offset, or the task's when the edit leaves its due date alone. A task that
 * didn't repeat keeps the due date its editor shows, unless that's before its
 * first day. One being added with a repeat didn't exist without it, so it comes
 * here with its series set. Null without a repeat or a start date.
 */
export function startSeries(
  task: TaskInsertRow,
  input: TaskUpdateInput,
  newDaysId: string
): { change: TaskUpdateInput; later: TaskInsertRow[] } | null {
  // Defaults, as `??` would bring back what the edit cleared.
  const {
    description = task.description,
    dueDate = task.dueDate ?? null,
    durationMinutes = task.durationMinutes,
    links = task.links,
    recurrence,
    startTime = task.startTime,
    title = task.title,
  } = input;
  const startDate = input.startDate ?? task.startDate;
  if (!(recurrence && startDate)) {
    return null;
  }
  const dates = generateOccurrences(recurrence, startDate);
  // What's done stays on the day it was done, before the pattern's days. So
  // does a task whose pattern has no day left.
  const isDone = (input.status ?? task.status) === "done";
  if (!dates[0] || (isDone && !dates[0].equals(startDate))) {
    dates.unshift(startDate);
  }
  let baseStartDate = startDate;
  const [firstDate = startDate] = dates;
  if (
    !task.seriesMasterId &&
    dueDate &&
    Temporal.PlainDate.compare(dueDate, firstDate) >= 0
  ) {
    baseStartDate = firstDate;
  } else if (task.startDate && isSame(dueDate, task.dueDate ?? null)) {
    baseStartDate = task.startDate;
  }
  const [first, ...later] = dates.map((date) => ({
    dueDate: getDueDateForOccurrence({
      baseDueDate: dueDate,
      baseStartDate,
      occurrenceDate: date,
    }),
    startDate: date,
  }));
  return {
    change: { ...input, ...first, isException: false, seriesMasterId: task.id },
    later: later.map((day) => ({
      ...day,
      description,
      durationMinutes,
      id: dayId(newDaysId, day.startDate),
      isException: false,
      links,
      recurrence: null,
      seriesMasterId: task.id,
      startTime,
      status: "todo",
      title,
      userId: task.userId,
    })),
  };
}

/** A series occurrence with a start date, which "following" edits need. */
export type DatedSeriesTask = TaskSelect & {
  seriesMasterId: string;
  startDate: Temporal.PlainDate;
};

export function isDatedSeriesTask(task: TaskSelect): task is DatedSeriesTask {
  return Boolean(task.seriesMasterId && task.startDate);
}

/** What the edit to `task` does to a task of its series, this or a later one. */
export function followingUpdater(
  task: DatedSeriesTask,
  input: TaskUpdateInput
) {
  const baseUpdate = buildSeriesUpdateBase(input);
  const dateContext = getDateScaleContext(task, input);
  const timeContext = getTimeScaleContext(task, input);
  return (seriesTask: TaskSelect) =>
    buildSeriesOccurrenceUpdate({
      baseUpdate,
      dateContext,
      seriesTask,
      timeContext,
    });
}

/** Whether "this and following" from `from` includes `task`. */
export const isFollowing = (task: TaskSelect, from: TaskSelect) =>
  isDatedSeriesTask(task) &&
  isDatedSeriesTask(from) &&
  task.seriesMasterId === from.seriesMasterId &&
  Temporal.PlainDate.compare(task.startDate, from.startDate) >= 0;

/**
 * What an edit to `task` for "this and following", or one that gives a single
 * task a repeat, makes of a list with its series, by the server's rules. A new
 * repeat without a `newDaysId` leaves the list as it is.
 */
export function editFollowing<T extends TaskSelect & { tags: unknown }>(
  tasks: T[],
  task: T,
  input: TaskUpdateInput,
  {
    newDaysId,
    now,
    tags,
  }: { newDaysId?: string; now: Temporal.Instant; tags?: T["tags"] }
): T[] {
  const common = { updatedAt: now, ...(tags !== undefined && { tags }) };
  const { recurrence } = input;
  const current =
    task.recurrence ??
    tasks.find(({ id }) => id === task.seriesMasterId)?.recurrence;
  if (recurrence !== undefined && !isSameRecurrence(recurrence, current)) {
    const series = newDaysId ? startSeries(task, input, newDaysId) : null;
    if (recurrence && !series) {
      return tasks;
    }
    const change = series?.change ?? { ...input, seriesMasterId: null };
    const days = (series?.later ?? []).map((day) => ({
      ...task,
      ...day,
      ...common,
      completedAt: null,
      createdAt: now,
    }));
    return [
      ...days,
      ...tasks
        .filter(
          (other) =>
            other.id === task.id ||
            other.isException ||
            !isFollowing(other, task)
        )
        .map((other) =>
          other.id === task.id ? { ...task, ...change, ...common } : other
        ),
    ];
  }
  if (!isDatedSeriesTask(task)) {
    return tasks;
  }
  const updateFor = followingUpdater(task, input);
  const { completedAt = task.completedAt, status = task.status } = input;
  return tasks.map((other) =>
    isFollowing(other, task)
      ? {
          ...other,
          ...updateFor(other),
          ...(other.id === task.id && { completedAt, status }),
          ...common,
        }
      : other
  );
}
