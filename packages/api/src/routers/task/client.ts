import { Database, DatabaseLive } from "@kompose/db";
import type { TaskTagInsert } from "@kompose/db/schema/tag";
import { tagTable, taskTagTable } from "@kompose/db/schema/tag";
import type {
  TaskInsert,
  TaskRecurrence,
  TaskSelect,
  TaskUpdate,
} from "@kompose/db/schema/task";
import { taskTable } from "@kompose/db/schema/task";
import type { SQL } from "drizzle-orm";
import { and, asc, EmptyFilter, eq, gte, inArray, max, ne } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { generateOccurrences } from "../../lib/recurrence";
import type { DeleteScope, TaskListParams, UpdateScope } from "./contract";
import { completedAtChange } from "./contract";
import {
  InvalidTaskError,
  SubtasksOutsideParentError,
  TaskNotFoundError,
} from "./errors";
import type { SubtaskNestingError, SubtaskSchedule } from "./subtasks";
import {
  isSubtaskInsideParent,
  moveSubtaskInsideParent,
  subtaskNestingError,
} from "./subtasks";

type TaskInsertRow = typeof taskTable.$inferInsert;

type SystemManagedTaskField = "createdAt" | "updatedAt";
type TaskInsertInput = Omit<TaskInsert, "createdAt" | "updatedAt"> & {
  createdAt?: never;
  tagIds?: string[];
  updatedAt?: never;
};
/** An `updatedAt` given here is written as is; without one the column's `$onUpdate` stamps now. */
type TaskUpdateInput = Omit<TaskUpdate, "createdAt"> & {
  createdAt?: never;
  tagIds?: string[];
};

function stripSystemManagedTaskFields<
  T extends Partial<Record<SystemManagedTaskField, unknown>>,
>(input: T): Omit<T, SystemManagedTaskField> {
  const { createdAt: _createdAt, updatedAt: _updatedAt, ...rest } = input;
  return rest;
}

/** Escape LIKE wildcards so a search for "50%" matches literally. */
const escapeLike = (value: string) => value.replace(/[\\%_]/gu, "\\$&");

/** The column holds UTC without an offset, so compare in UTC. */
const utcFilter = (instant: string | null | undefined) =>
  instant ? Temporal.Instant.from(instant).toString() : EmptyFilter;

/**
 * The user's tasks with their tags, newest first. Params left unset don't
 * filter (Drizzle needs `EmptyFilter` there; `undefined` throws).
 */
const dbSelect = (userId: string, params: TaskListParams) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const text = params.query ? `%${escapeLike(params.query)}%` : null;
    return yield* db.query.taskTable
      .findMany({
        limit: params.limit ?? undefined,
        orderBy: { createdAt: "desc", id: "asc" },
        where: {
          completedAt: {
            gte: utcFilter(params.completedAtMin),
            lte: utcFilter(params.completedAtMax),
          },
          dueDate: {
            gte: params.dueDateMin ?? EmptyFilter,
            lte: params.dueDateMax ?? EmptyFilter,
          },
          OR: text
            ? [{ title: { ilike: text } }, { description: { ilike: text } }]
            : EmptyFilter,
          parentTaskId: params.parentTaskId ?? EmptyFilter,
          startDate: {
            gte: params.startDateMin ?? EmptyFilter,
            lte: params.startDateMax ?? EmptyFilter,
          },
          status: params.status?.length ? { in: params.status } : EmptyFilter,
          // Tasks with any of the given tags
          tags: params.tagIds?.length
            ? { id: { in: params.tagIds } }
            : EmptyFilter,
          userId,
        },
        with: { tags: true },
      })
      .pipe(Effect.orDie);
  });

const dbSelectById = (userId: string, taskId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .select()
      .from(taskTable)
      .where(and(eq(taskTable.id, taskId), eq(taskTable.userId, userId)))
      .pipe(Effect.orDie);
  });

/**
 * Updates the parent's subtasks that match `where`. One moved to another
 * parent since it was read is skipped.
 */
const dbUpdateSubtasks = (
  userId: string,
  parentTaskId: string,
  input: TaskUpdate,
  where: SQL
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .update(taskTable)
      .set(input)
      .where(
        and(
          eq(taskTable.parentTaskId, parentTaskId),
          eq(taskTable.userId, userId),
          where
        )
      )
      .returning()
      .pipe(Effect.orDie);
  });

const dbSelectBySeriesFrom = (
  userId: string,
  seriesMasterId: string,
  fromDate: string
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .select()
      .from(taskTable)
      .where(
        and(
          eq(taskTable.seriesMasterId, seriesMasterId),
          eq(taskTable.userId, userId),
          gte(taskTable.startDate, fromDate)
        )
      )
      .orderBy(asc(taskTable.startDate))
      .pipe(Effect.orDie);
  });

const dbSelectByIdsWithTags = (userId: string, taskIds: string[]) =>
  Effect.gen(function* () {
    if (taskIds.length === 0) {
      return [];
    }
    const db = yield* Database;
    return yield* db.query.taskTable
      .findMany({
        where: { id: { in: taskIds }, userId },
        with: { tags: true },
      })
      .pipe(Effect.orDie);
  });

const dbInsert = (values: TaskInsertRow[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .insert(taskTable)
      .values(values)
      .returning()
      .pipe(Effect.orDie);
  });

const dbUpdate = (
  userId: string,
  taskId: string,
  input: TaskUpdate & { isException?: boolean }
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .update(taskTable)
      .set(input)
      .where(and(eq(taskTable.id, taskId), eq(taskTable.userId, userId)))
      .returning()
      .pipe(Effect.orDie);
  });

const dbDelete = (userId: string, taskId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .delete(taskTable)
      .where(and(eq(taskTable.id, taskId), eq(taskTable.userId, userId)))
      .pipe(Effect.orDie);
  });

const dbDeleteBySeriesFrom = (
  userId: string,
  seriesMasterId: string,
  fromDate: string
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .delete(taskTable)
      .where(
        and(
          eq(taskTable.seriesMasterId, seriesMasterId),
          eq(taskTable.userId, userId),
          gte(taskTable.startDate, fromDate)
        )
      )
      .pipe(Effect.orDie);
  });

const dbDeleteNonExceptionsBySeriesFrom = (
  userId: string,
  seriesMasterId: string,
  fromDate: string
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .delete(taskTable)
      .where(
        and(
          eq(taskTable.seriesMasterId, seriesMasterId),
          eq(taskTable.userId, userId),
          gte(taskTable.startDate, fromDate),
          eq(taskTable.isException, false)
        )
      )
      .pipe(Effect.orDie);
  });

const dbInsertTaskTags = (values: TaskTagInsert[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .insert(taskTagTable)
      .values(values)
      .returning()
      .pipe(Effect.orDie);
  });

const dbDeleteTaskTagsForTasks = (taskIds: string[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .delete(taskTagTable)
      .where(inArray(taskTagTable.taskId, taskIds))
      .pipe(Effect.orDie);
  });

const dbSelectTagIdsForUser = (userId: string, tagIds: string[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .select({ id: tagTable.id })
      .from(tagTable)
      .where(and(eq(tagTable.userId, userId), inArray(tagTable.id, tagIds)))
      .pipe(Effect.orDie);
  });

function normalizeTagIds(tagIds: string[]): string[] {
  return Array.from(new Set(tagIds.filter(Boolean)));
}

function buildTaskTagRows(
  taskIds: string[],
  tagIds: string[]
): TaskTagInsert[] {
  return taskIds.flatMap((taskId) =>
    tagIds.map((tagId) => ({ tagId, taskId }))
  );
}

/**
 * The given tag IDs, deduplicated and limited to tags this user owns, or
 * undefined when the input sets no tags.
 */
const resolveTagIdsForUser = (userId: string, tagIds: string[] | undefined) =>
  Effect.gen(function* () {
    if (tagIds === undefined) {
      return;
    }
    const uniqueTagIds = normalizeTagIds(tagIds);
    if (uniqueTagIds.length === 0) {
      return [] as string[];
    }

    const rows = yield* dbSelectTagIdsForUser(userId, uniqueTagIds);
    return rows.map((row) => row.id);
  });

const insertTaskTagsForTasks = (taskIds: string[], tagIds: string[]) =>
  Effect.gen(function* () {
    if (taskIds.length === 0 || tagIds.length === 0) {
      return;
    }

    yield* dbInsertTaskTags(buildTaskTagRows(taskIds, tagIds));
  });

const replaceTaskTagsForTasks = (taskIds: string[], tagIds: string[]) =>
  Effect.gen(function* () {
    // Replace tag links atomically by clearing then inserting.
    if (taskIds.length === 0) {
      return;
    }

    yield* dbDeleteTaskTagsForTasks(taskIds);
    if (tagIds.length === 0) {
      return;
    }

    yield* dbInsertTaskTags(buildTaskTagRows(taskIds, tagIds));
  });

// ============================================================================
// Business logic helpers
// ============================================================================

/** Build task rows for a recurring series */
function getDueDateForOccurrence(params: {
  baseStartDate: Temporal.PlainDate;
  baseDueDate: Temporal.PlainDate | null;
  occurrenceDate: Temporal.PlainDate;
}): string | null {
  // If the series has no due date, keep it unset for all occurrences.
  if (!params.baseDueDate) {
    return null;
  }

  // Preserve the original due-date offset from the series start date.
  const offset = params.baseStartDate.until(params.baseDueDate, {
    largestUnit: "days",
  });

  return params.occurrenceDate.add(offset).toString();
}

/**
 * Compare recurrence objects (undefined treated as null). Postgres returns
 * jsonb keys in its own order, and toggling a weekday in an editor reorders
 * `byDay`, so both are sorted before comparing.
 */
function isSameRecurrence(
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

/**
 * Occurrence rows in a recurring series may store recurrence as null while the
 * master stores the actual pattern. When an occurrence edit submits null
 * recurrence unchanged, treat it as "no recurrence update" instead of a
 * destructive recurrence-change request.
 */
function shouldCompareFollowingRecurrenceChange(
  task: TaskSelect,
  input: TaskUpdateInput
): boolean {
  if (input.recurrence === undefined) {
    return false;
  }

  if (
    task.seriesMasterId &&
    task.recurrence === null &&
    input.recurrence === null
  ) {
    return false;
  }

  return true;
}

/** Resolve recurrence for comparison (occurrences may store null while master stores pattern). */
const resolveComparableRecurrence = Effect.fn("resolveComparableRecurrence")(
  function* (userId: string, task: TaskSelect) {
    if (task.recurrence || !task.seriesMasterId) {
      return task.recurrence ?? null;
    }

    const masterTasks = yield* dbSelectById(userId, task.seriesMasterId);
    return masterTasks[0]?.recurrence ?? null;
  }
);

/** Whether an edit to `task` changes its series' recurrence pattern. */
const changesSeriesRecurrence = (
  userId: string,
  task: TaskSelect,
  input: TaskUpdateInput
) =>
  Effect.gen(function* () {
    if (!shouldCompareFollowingRecurrenceChange(task, input)) {
      return false;
    }
    const comparableRecurrence = yield* resolveComparableRecurrence(
      userId,
      task
    );
    return !isSameRecurrence(input.recurrence, comparableRecurrence);
  });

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
        key !== "tagIds"
    )
  ) as TaskUpdate;
}

/** Parse a date string into Temporal.PlainDate (or null). */
function parsePlainDate(
  value: string | null | undefined
): Temporal.PlainDate | null {
  return value ? Temporal.PlainDate.from(value) : null;
}

/** Parse a time string into Temporal.PlainTime (or null). */
function parsePlainTime(
  value: string | null | undefined
): Temporal.PlainTime | null {
  return value ? Temporal.PlainTime.from(value) : null;
}

interface DueDateScaleBase {
  baseDueDate: Temporal.PlainDate | null;
  baseStartDate: Temporal.PlainDate;
}

interface DateScaleContext {
  baseDueDate: Temporal.PlainDate | null;
  baseStartDate: Temporal.PlainDate | null;
  dueDateChanged: boolean;
  dueDateScaleBase: DueDateScaleBase | null;
  nextDueDate: Temporal.PlainDate | null;
  nextStartDate: Temporal.PlainDate | null;
  shouldClearDueDate: boolean;
  startDateChanged: boolean;
  startDateDelta: Temporal.Duration | null;
}

interface TimeScaleContext {
  baseStartTime: Temporal.PlainTime | null;
  nextStartTime: Temporal.PlainTime | null;
  startTimeChanged: boolean;
  startTimeDelta: Temporal.Duration | null;
  startTimeMode: "none" | "clear" | "set" | "shift";
}

/** Compute date-change context for a series update. */
function getDateScaleContext(
  task: TaskSelect,
  input: TaskUpdate
): DateScaleContext {
  // Base values from the edited occurrence.
  const baseStartDate = parsePlainDate(task.startDate);
  const baseDueDate = parsePlainDate(task.dueDate);

  // Presence flags distinguish "not provided" from "explicit null".
  const hasStartDate = input.startDate !== undefined;
  const hasDueDate = input.dueDate !== undefined;

  const startDateChanged = hasStartDate && input.startDate !== task.startDate;
  const dueDateChanged = hasDueDate && input.dueDate !== task.dueDate;

  const nextStartDate = hasStartDate
    ? parsePlainDate(input.startDate)
    : baseStartDate;
  const nextDueDate = hasDueDate ? parsePlainDate(input.dueDate) : baseDueDate;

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
    baseDueDate,
    baseStartDate,
    dueDateChanged,
    dueDateScaleBase,
    nextDueDate,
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
  const baseStartTime = parsePlainTime(task.startTime);
  const hasStartTime = input.startTime !== undefined;
  const startTimeChanged = hasStartTime && input.startTime !== task.startTime;
  const nextStartTime = hasStartTime
    ? parsePlainTime(input.startTime)
    : baseStartTime;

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

  return {
    baseStartTime,
    nextStartTime,
    startTimeChanged,
    startTimeDelta,
    startTimeMode,
  };
}

interface SeriesOccurrenceUpdateParams {
  baseUpdate: TaskUpdate;
  dateContext: DateScaleContext;
  inputStartTime: string | null | undefined;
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
  let effectiveStartDate = params.seriesTask.startDate
    ? Temporal.PlainDate.from(params.seriesTask.startDate)
    : null;

  if (params.dateContext.startDateChanged) {
    if (!params.dateContext.nextStartDate) {
      update.startDate = null;
      effectiveStartDate = null;
    } else if (params.dateContext.startDateDelta && effectiveStartDate) {
      const shifted = effectiveStartDate.add(params.dateContext.startDateDelta);
      update.startDate = shifted.toString();
      effectiveStartDate = shifted;
    } else {
      update.startDate = params.dateContext.nextStartDate.toString();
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
  } else if (
    params.timeContext.startTimeMode === "set" &&
    params.inputStartTime
  ) {
    update.startTime = params.inputStartTime;
  } else if (
    params.timeContext.startTimeMode === "shift" &&
    params.timeContext.startTimeDelta &&
    params.seriesTask.startTime
  ) {
    update.startTime = Temporal.PlainTime.from(params.seriesTask.startTime)
      .add(params.timeContext.startTimeDelta)
      .toString();
  }

  return update;
}

/** Build task rows for a recurring series */
function buildRecurringTaskRows(
  userId: string,
  input: TaskInsert,
  recurrence: TaskRecurrence,
  startDate: string
): TaskInsertRow[] {
  const masterId = uuidv7();
  const parsedStartDate = Temporal.PlainDate.from(startDate);
  const parsedDueDate = input.dueDate
    ? Temporal.PlainDate.from(input.dueDate)
    : null;
  const occurrenceDates = generateOccurrences(recurrence, parsedStartDate);

  return occurrenceDates.map((date, index) => {
    const id = index === 0 ? masterId : uuidv7();
    return {
      ...input,
      // Keep the due date offset aligned with each occurrence's start date.
      dueDate: getDueDateForOccurrence({
        baseDueDate: parsedDueDate,
        baseStartDate: parsedStartDate,
        occurrenceDate: date,
      }),
      id,
      isException: false,
      recurrence: index === 0 ? recurrence : null,
      seriesMasterId: masterId,
      startDate: date.toString(),
      userId,
    };
  });
}

/**
 * Insert rows for occurrences of a series built from an edited task. Each
 * field takes the edit's value, else the task's, and due dates keep the
 * series' start-to-due offset.
 */
function buildOccurrenceRowsFromTask(params: {
  input: TaskUpdateInput;
  occurrenceDates: Temporal.PlainDate[];
  seriesMasterId: string;
  seriesStartDate: Temporal.PlainDate;
  task: TaskSelect;
  userId: string;
}): TaskInsertRow[] {
  const { input, task } = params;
  const baseDueDate = parsePlainDate(input.dueDate ?? task.dueDate);

  return params.occurrenceDates.map((date) => ({
    description: input.description ?? task.description,
    dueDate: getDueDateForOccurrence({
      baseDueDate,
      baseStartDate: params.seriesStartDate,
      occurrenceDate: date,
    }),
    durationMinutes: input.durationMinutes ?? task.durationMinutes,
    id: uuidv7(),
    isException: false,
    links: input.links ?? task.links,
    recurrence: null,
    seriesMasterId: params.seriesMasterId,
    startDate: date.toString(),
    startTime: input.startTime ?? task.startTime,
    status: "todo",
    title: input.title ?? task.title,
    userId: params.userId,
  }));
}

/** A series occurrence with a start date, which "following" edits need. */
type DatedSeriesTask = TaskSelect & {
  seriesMasterId: string;
  startDate: string;
};

function isDatedSeriesTask(task: TaskSelect): task is DatedSeriesTask {
  return Boolean(task.seriesMasterId && task.startDate);
}

/** Replace this and later non-exception occurrences with a new recurrence pattern. */
const regenerateOccurrences = Effect.fn("regenerateOccurrences")(function* (
  userId: string,
  task: DatedSeriesTask,
  input: TaskUpdateInput
) {
  yield* dbDeleteNonExceptionsBySeriesFrom(
    userId,
    task.seriesMasterId,
    task.startDate
  );

  // If recurrence is being removed, we're done
  if (!input.recurrence) {
    return [] as TaskSelect[];
  }

  // The first new occurrence is the new series master.
  const seriesMasterId = uuidv7();
  const seriesStartDate = Temporal.PlainDate.from(task.startDate);
  const taskRows = buildOccurrenceRowsFromTask({
    input,
    occurrenceDates: generateOccurrences(input.recurrence, seriesStartDate),
    seriesMasterId,
    seriesStartDate,
    task,
    userId,
  }).map((row, index) =>
    index === 0
      ? { ...row, id: seriesMasterId, recurrence: input.recurrence }
      : row
  );
  return yield* dbInsert(taskRows);
});

/** Update a recurring series by scaling date/time offsets across occurrences. */
const updateSeriesWithScaledDates = Effect.fn("updateSeriesWithScaledDates")(
  function* (userId: string, task: DatedSeriesTask, input: TaskUpdateInput) {
    const seriesTasks = yield* dbSelectBySeriesFrom(
      userId,
      task.seriesMasterId,
      task.startDate
    );

    // Build a base update object (exclude per-occurrence date/time fields).
    const baseUpdate = buildSeriesUpdateBase(input);

    // Compute date/time scaling rules based on the edited occurrence.
    const dateContext = getDateScaleContext(task, input);
    const timeContext = getTimeScaleContext(task, input);

    const updatedTasks: TaskSelect[] = [];

    for (const seriesTask of seriesTasks) {
      const update = buildSeriesOccurrenceUpdate({
        baseUpdate,
        dateContext,
        inputStartTime: input.startTime,
        seriesTask,
        timeContext,
      });

      // Avoid issuing a no-op update.
      if (Object.keys(update).length === 0) {
        updatedTasks.push(seriesTask);
        continue;
      }

      const updated = yield* dbUpdate(userId, seriesTask.id, update);
      updatedTasks.push(...updated);
    }

    return updatedTasks;
  }
);

/** Convert a non-recurring task to a recurring series */
const convertToRecurring = Effect.fn("convertToRecurring")(function* (
  userId: string,
  task: TaskSelect,
  input: TaskUpdateInput
) {
  const startDate = input.startDate ?? task.startDate;
  if (!startDate) {
    return yield* Effect.fail(
      new InvalidTaskError({
        message: "Task must have startDate to convert",
      })
    );
  }
  if (!input.recurrence) {
    return yield* Effect.fail(
      new InvalidTaskError({
        message: "Recurrence is required to convert",
      })
    );
  }

  // Generate occurrence dates (first one is the existing task's date)
  const seriesStartDate = Temporal.PlainDate.from(startDate);
  const occurrenceDates = generateOccurrences(
    input.recurrence,
    seriesStartDate
  );

  // Update the existing task to be the master
  const updatedMaster = yield* dbUpdate(userId, task.id, {
    ...input,
    isException: false,
    seriesMasterId: task.id,
  });

  // If only one occurrence (the master), we're done
  if (occurrenceDates.length <= 1) {
    return updatedMaster;
  }

  // Build additional occurrence rows (skip first since that's the master)
  const additionalRows = buildOccurrenceRowsFromTask({
    input,
    occurrenceDates: occurrenceDates.slice(1),
    seriesMasterId: task.id,
    seriesStartDate,
    task,
    userId,
  });

  const insertedOccurrences = yield* dbInsert(additionalRows);
  return [...updatedMaster, ...insertedOccurrences];
});

/** Handle scope=following update for recurring task */
const updateFollowing = Effect.fn("updateFollowing")(function* (
  userId: string,
  task: TaskSelect,
  input: TaskUpdateInput,
  recurrenceChanged: boolean
) {
  // Without a start date there is no "following"; edit this occurrence alone.
  if (!isDatedSeriesTask(task)) {
    return yield* dbUpdate(userId, task.id, { ...input, isException: true });
  }

  // Completion belongs to the selected occurrence, even when its edits
  // apply to the series. A regenerated first row replaces that occurrence.
  const { completedAt, status, ...seriesInput } = input;
  const updatedTasks = recurrenceChanged
    ? yield* regenerateOccurrences(userId, task, seriesInput)
    : yield* updateSeriesWithScaledDates(userId, task, seriesInput);
  const selected =
    updatedTasks.find((row) => row.id === task.id) ??
    (task.isException ? task : updatedTasks[0]);
  const selectedStatus = status ?? task.status;
  if (selected && selected.status !== selectedStatus) {
    yield* dbUpdate(userId, selected.id, {
      completedAt: completedAt === undefined ? task.completedAt : completedAt,
      status: selectedStatus,
    });
    if (!updatedTasks.some((row) => row.id === selected.id)) {
      updatedTasks.push(selected);
    }
  }
  return updatedTasks;
});

// ============================================================================
// Subtasks
// ============================================================================

/** Writes an edit to `task` the way its scope asks. Returns the rows. */
const writeEdit = Effect.fn("writeEdit")(function* ({
  dbInput,
  recurrenceChanged,
  scope,
  task,
  userId,
}: {
  dbInput: TaskUpdateInput;
  recurrenceChanged: boolean;
  scope: UpdateScope;
  task: TaskSelect;
  userId: string;
}) {
  if (task.seriesMasterId && scope === "following") {
    return yield* updateFollowing(userId, task, dbInput, recurrenceChanged);
  }
  if (!task.seriesMasterId && dbInput.recurrence) {
    return yield* convertToRecurring(userId, task, dbInput);
  }
  if (Object.keys(dbInput).length > 0) {
    // Edit this task alone, marked as an exception to its series.
    return yield* dbUpdate(userId, task.id, { ...dbInput, isException: true });
  }
  // Nothing to write. Lock the row and read it again, so the subtask rules
  // see a reschedule that committed after the caller read it.
  const db = yield* Database;
  return yield* db
    .select()
    .from(taskTable)
    .where(and(eq(taskTable.id, task.id), eq(taskTable.userId, userId)))
    .for("update")
    .pipe(Effect.orDie);
});

/** For an update: what may happen to the task's subtasks. */
interface SubtaskOptions {
  completeOpenSubtasks?: boolean;
  moveSubtasksInside?: boolean;
}

const nestingMessages: Record<SubtaskNestingError, string> = {
  hasSubtasks: "A task with subtasks can't become a subtask.",
  ownParent: "A task can't be its own subtask.",
  parentIsSubtask: "A subtask can't have subtasks of its own.",
  recurring: "Repeating tasks can't have subtasks or be one.",
};

function toSchedule(task: TaskSelect): SubtaskSchedule {
  return {
    dueDate: parsePlainDate(task.dueDate),
    durationMinutes: task.durationMinutes,
    startDate: parsePlainDate(task.startDate),
    startTime: parsePlainTime(task.startTime),
  };
}

/**
 * The parents, failing when one isn't the user's. They stay locked until the
 * write commits, so a subtask saved against a parent's old dates and the
 * parent's new dates can't both pass.
 */
const lockParents = (
  userId: string,
  parentTaskIds: ReadonlyArray<string | null | undefined>
) =>
  Effect.gen(function* () {
    const ids = [...new Set(parentTaskIds)].filter((id) => id != null);
    if (ids.length === 0) {
      return [];
    }
    const db = yield* Database;
    const parents = yield* db
      .select()
      .from(taskTable)
      .where(and(inArray(taskTable.id, ids), eq(taskTable.userId, userId)))
      .for("update")
      .pipe(Effect.orDie);
    if (parents.length < ids.length) {
      return yield* Effect.fail(
        new InvalidTaskError({ message: "Parent task not found." })
      );
    }
    return parents;
  });

/**
 * Keeps `parent`'s subtasks inside its dates, moving them when `options`
 * allow and refusing otherwise, and completes them when asked. Returns the
 * subtasks it changed.
 */
const updateSubtasksOf = Effect.fn("updateSubtasksOf")(function* (
  userId: string,
  parent: TaskSelect,
  subtasks: TaskSelect[],
  options: SubtaskOptions
) {
  // `checkParents` has refused a subtask with subtasks of its own.
  if (parent.seriesMasterId !== null) {
    return yield* Effect.fail(
      new InvalidTaskError({ message: nestingMessages.recurring })
    );
  }
  const dates = toSchedule(parent);
  const outside = subtasks.filter(
    (subtask) => !isSubtaskInsideParent(toSchedule(subtask), dates)
  );
  if (
    outside.length > 0 &&
    dates.startDate &&
    dates.dueDate &&
    Temporal.PlainDate.compare(dates.startDate, dates.dueDate) > 0
  ) {
    // No day is inside, so there is nowhere to move them.
    return yield* Effect.fail(
      new InvalidTaskError({
        message: "A task with dated subtasks can't start after its due date.",
      })
    );
  }
  if (outside.length > 0 && !options.moveSubtasksInside) {
    return yield* Effect.fail(
      new SubtasksOutsideParentError({
        subtasks: outside.map(({ id, title }) => ({ id, title })),
      })
    );
  }
  const changed: TaskSelect[] = [];
  for (const subtask of outside) {
    const moved = moveSubtaskInsideParent(toSchedule(subtask), dates);
    changed.push(
      ...(yield* dbUpdateSubtasks(
        userId,
        parent.id,
        {
          dueDate: moved.dueDate?.toString() ?? null,
          durationMinutes: moved.durationMinutes,
          startDate: moved.startDate?.toString() ?? null,
        },
        eq(taskTable.id, subtask.id)
      ))
    );
  }
  if (options.completeOpenSubtasks && parent.status === "done") {
    changed.push(
      ...(yield* dbUpdateSubtasks(
        userId,
        parent.id,
        { completedAt: new Date().toISOString(), status: "done" },
        ne(taskTable.status, "done")
      ))
    );
  }
  return changed;
});

/**
 * Locks the parent `task` will have before the edit locks the task itself, the
 * order a parent's own update locks them in. Series edits can replace or
 * delete a series task's rows, so one can't take a parent.
 */
const lockParentBeforeEdit = Effect.fn("lockParentBeforeEdit")(function* (
  userId: string,
  task: TaskSelect,
  parentTaskId: string | null | undefined
) {
  if (parentTaskId && task.seriesMasterId) {
    return yield* Effect.fail(
      new InvalidTaskError({ message: nestingMessages.recurring })
    );
  }
  yield* lockParents(userId, [parentTaskId ?? task.parentTaskId]);
});

/** Where a task added under the locked `parentTaskId` goes: last. */
const nextSubtaskPosition = Effect.fn("nextSubtaskPosition")(function* (
  parentTaskId: string
) {
  const db = yield* Database;
  const [row] = yield* db
    .select({ last: max(taskTable.subtaskPosition) })
    .from(taskTable)
    .where(eq(taskTable.parentTaskId, parentTaskId))
    .pipe(Effect.orDie);
  return (row?.last ?? -1) + 1;
});

/** Fails when a written task can't be under its parent. */
const checkParents = Effect.fn("checkParents")(function* (
  userId: string,
  written: TaskSelect[],
  subtasks: TaskSelect[]
) {
  const parents = yield* lockParents(
    userId,
    written.map((task) => task.parentTaskId)
  );
  for (const task of written) {
    const parent = parents.find(({ id }) => id === task.parentTaskId);
    if (!parent) {
      continue;
    }
    const nesting = subtaskNestingError(
      {
        hasSubtasks: subtasks.some(
          (subtask) => subtask.parentTaskId === task.id
        ),
        id: task.id,
        recurring: task.seriesMasterId !== null,
      },
      parent
    );
    if (nesting) {
      return yield* Effect.fail(
        new InvalidTaskError({ message: nestingMessages[nesting] })
      );
    }
    if (!isSubtaskInsideParent(toSchedule(task), toSchedule(parent))) {
      return yield* Effect.fail(
        new InvalidTaskError({
          message: `A subtask's dates must be within its parent's (${parent.startDate ?? "no start"} to ${parent.dueDate ?? "no due date"}), and a timed subtask must end by the end of the parent's due day.`,
        })
      );
    }
  }
});

/**
 * Checks the written rows against the subtask rules (documents/state.md,
 * "Subtasks"); a failure rolls back the write. Returns the subtasks it changed
 * as `options` allow.
 */
const applySubtaskRules = Effect.fn("applySubtaskRules")(function* (
  userId: string,
  written: TaskSelect[],
  options: SubtaskOptions
) {
  const db = yield* Database;
  const subtasks = yield* db.query.taskTable
    .findMany({
      where: { parentTaskId: { in: written.map(({ id }) => id) }, userId },
    })
    .pipe(Effect.orDie);
  yield* checkParents(userId, written, subtasks);
  const changed: TaskSelect[] = [];
  for (const task of written) {
    const ownSubtasks = subtasks.filter(
      (subtask) => subtask.parentTaskId === task.id
    );
    if (ownSubtasks.length > 0) {
      changed.push(
        ...(yield* updateSubtasksOf(userId, task, ownSubtasks, options))
      );
    }
  }
  return changed;
});

/**
 * Runs a write in one transaction, so a broken subtask rule rolls it all
 * back. Queries inside join it.
 */
const inTransaction = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db.transaction(() => effect);
  }).pipe(
    // The transaction failing to begin or commit.
    Effect.catchTag("SqlError", Effect.die)
  );

// ============================================================================
// Service Definition (Effect.Service + Effect.fn pattern)
// ============================================================================

export class TaskService extends Context.Service<TaskService>()("TaskService", {
  make: Effect.gen(function* () {
    const listTasks = Effect.fn("TaskService.listTasks")(function* (
      userId: string,
      params: TaskListParams
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      return yield* dbSelect(userId, params);
    });

    const getTask = Effect.fn("TaskService.getTask")(function* (
      userId: string,
      taskId: string
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      const [task] = yield* dbSelectByIdsWithTags(userId, [taskId]);
      if (!task) {
        return yield* Effect.fail(new TaskNotFoundError({ taskId }));
      }
      return task;
    });

    const createTask = Effect.fn("TaskService.createTask")(function* (
      userId: string,
      input: TaskInsertInput
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      const { tagIds, ...unsafeTaskInput } = input;
      const taskInput = {
        ...stripSystemManagedTaskFields(unsafeTaskInput),
        completedAt: input.status === "done" ? new Date().toISOString() : null,
      };
      const normalizedTagIds = yield* resolveTagIdsForUser(userId, tagIds);

      if (taskInput.recurrence && !taskInput.startDate) {
        return yield* Effect.fail(
          new InvalidTaskError({
            message: "Recurring tasks require a startDate",
          })
        );
      }

      const { parentTaskId } = taskInput;
      yield* lockParents(userId, [parentTaskId]);
      const subtaskPosition = parentTaskId
        ? yield* nextSubtaskPosition(parentTaskId)
        : 0;
      const tasks = yield* dbInsert(
        taskInput.recurrence && taskInput.startDate
          ? buildRecurringTaskRows(
              userId,
              taskInput,
              taskInput.recurrence,
              taskInput.startDate
            )
          : [{ ...taskInput, id: uuidv7(), subtaskPosition, userId }]
      );
      // A new task has no subtasks yet.
      yield* checkParents(userId, tasks, []);
      if (normalizedTagIds) {
        yield* insertTaskTagsForTasks(
          tasks.map((task) => task.id),
          normalizedTagIds
        );
      }
      return yield* dbSelectByIdsWithTags(
        userId,
        tasks.map((task) => task.id)
      );
    }, inTransaction);

    const updateTask = Effect.fn("TaskService.updateTask")(function* (
      userId: string,
      taskId: string,
      input: TaskUpdateInput,
      scope: UpdateScope,
      subtaskOptions: SubtaskOptions
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      yield* Effect.annotateCurrentSpan("taskId", taskId);
      yield* Effect.annotateCurrentSpan("scope", scope);
      // Get the task to check if it's recurring
      const [task] = yield* dbSelectById(userId, taskId);

      if (!task) {
        return yield* Effect.fail(new TaskNotFoundError({ taskId }));
      }

      const { createdAt: _createdAt, tagIds, ...rest } = input;
      const edits = {
        ...rest,
        ...completedAtChange(
          task.status,
          rest.status,
          new Date().toISOString()
        ),
      };
      const normalizedTagIds = yield* resolveTagIdsForUser(userId, tagIds);
      yield* lockParentBeforeEdit(userId, task, edits.parentTaskId);
      // A task moved under a parent goes last.
      const dbInput =
        edits.parentTaskId && edits.parentTaskId !== task.parentTaskId
          ? {
              ...edits,
              subtaskPosition: yield* nextSubtaskPosition(edits.parentTaskId),
            }
          : edits;
      const recurrenceChanged =
        scope === "following" &&
        (yield* changesSeriesRecurrence(userId, task, dbInput));

      // Regenerating a series replaces its rows. When the edit doesn't set
      // tags, read this task's tags now so the new rows can keep them.
      const carriedTagIds =
        normalizedTagIds === undefined && recurrenceChanged
          ? ((yield* dbSelectByIdsWithTags(userId, [taskId]))[0]?.tags.map(
              (tag) => tag.id
            ) ?? [])
          : [];

      const updatedTasks = yield* writeEdit({
        dbInput,
        recurrenceChanged,
        scope,
        task,
        userId,
      });

      const tagIdsToSet =
        normalizedTagIds ??
        (carriedTagIds.length > 0 ? carriedTagIds : undefined);
      if (tagIdsToSet !== undefined) {
        yield* replaceTaskTagsForTasks(
          updatedTasks.map((updated) => updated.id),
          tagIdsToSet
        );
      }

      const changedSubtasks = yield* applySubtaskRules(
        userId,
        updatedTasks,
        subtaskOptions
      );
      return yield* dbSelectByIdsWithTags(
        userId,
        [...updatedTasks, ...changedSubtasks].map(({ id }) => id)
      );
    }, inTransaction);

    const deleteTask = Effect.fn("TaskService.deleteTask")(function* (
      userId: string,
      taskId: string,
      scope: DeleteScope
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      yield* Effect.annotateCurrentSpan("taskId", taskId);
      yield* Effect.annotateCurrentSpan("scope", scope);
      // Get the task to check if it's recurring
      const [task] = yield* dbSelectById(userId, taskId);

      // Task already deleted or doesn't exist
      if (!task) {
        return;
      }

      // Non-recurring or scope=this: delete single task
      if (!task.seriesMasterId || scope === "this") {
        yield* dbDelete(userId, taskId);
        return;
      }

      // scope=following: delete this task and all future tasks in series
      if (scope === "following" && task.startDate) {
        yield* dbDeleteBySeriesFrom(
          userId,
          task.seriesMasterId,
          task.startDate
        );
      }
    });

    /**
     * Puts `subtaskIds` first among the parent's subtasks, in that order,
     * and the rest after them as they were. Returns every subtask, in order.
     */
    const reorderSubtasks = Effect.fn("TaskService.reorderSubtasks")(function* (
      userId: string,
      parentTaskId: string,
      subtaskIds: readonly string[]
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      yield* Effect.annotateCurrentSpan("taskId", parentTaskId);
      yield* lockParents(userId, [parentTaskId]);
      const db = yield* Database;
      const subtasks = yield* db
        .select()
        .from(taskTable)
        .where(
          and(
            eq(taskTable.parentTaskId, parentTaskId),
            eq(taskTable.userId, userId)
          )
        )
        .orderBy(
          asc(taskTable.subtaskPosition),
          asc(taskTable.createdAt),
          asc(taskTable.id)
        )
        .pipe(Effect.orDie);
      const ids = subtasks.map(({ id }) => id);
      const listed = new Set(subtaskIds);
      if ([...listed].some((id) => !ids.includes(id))) {
        return yield* Effect.fail(
          new InvalidTaskError({
            message: "Only the task's own subtasks can be reordered.",
          })
        );
      }
      const order = [...listed, ...ids.filter((id) => !listed.has(id))];
      for (const subtask of subtasks) {
        const subtaskPosition = order.indexOf(subtask.id);
        if (subtask.subtaskPosition !== subtaskPosition) {
          // Kept, or the reorder would move undated subtasks to the top of
          // the Inbox, which lists the latest updated first.
          const { updatedAt } = subtask;
          yield* dbUpdateSubtasks(
            userId,
            parentTaskId,
            { subtaskPosition, updatedAt },
            eq(taskTable.id, subtask.id)
          );
        }
      }
      const reordered = yield* dbSelectByIdsWithTags(userId, order);
      return reordered.toSorted(
        (a, b) => order.indexOf(a.id) - order.indexOf(b.id)
      );
    }, inTransaction);

    return {
      createTask,
      deleteTask,
      getTask,
      listTasks,
      reorderSubtasks,
      updateTask,
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make).pipe(
    Layer.provide(DatabaseLive)
  );
}
