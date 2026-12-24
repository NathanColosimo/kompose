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
import { and, asc, EmptyFilter, eq, gte, inArray, sql } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { generateOccurrences } from "../../lib/recurrence";
import type {
  DeleteScope,
  RestoredTask,
  TaskListParams,
  UpdateScope,
} from "./contract";
import { completedAtChange } from "./contract";
import { InvalidTaskError, TaskNotFoundError } from "./errors";
import { isSubtaskInsideParent, moveSubtaskInsideParent } from "./subtasks";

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
            gte: params.completedAtMin ?? EmptyFilter,
            lte: params.completedAtMax ?? EmptyFilter,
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

const dbSelectBySeriesFrom = (
  userId: string,
  seriesMasterId: string,
  fromDate: Temporal.PlainDate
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

/** What a create with this ID made: the task, or every one of its series. */
const dbSelectMade = (userId: string, taskId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db.query.taskTable
      .findMany({
        where: { OR: [{ id: taskId }, { seriesMasterId: taskId }], userId },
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
  fromDate: Temporal.PlainDate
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
  fromDate: Temporal.PlainDate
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

/** Build task rows for a recurring series */
function buildRecurringTaskRows(
  userId: string,
  input: TaskInsertRow,
  recurrence: TaskRecurrence,
  startDate: Temporal.PlainDate
): TaskInsertRow[] {
  const occurrenceDates = generateOccurrences(recurrence, startDate);

  return occurrenceDates.map((date, index) => {
    const id = index === 0 ? input.id : uuidv7();
    return {
      ...input,
      // Keep the due date offset aligned with each occurrence's start date.
      dueDate: getDueDateForOccurrence({
        baseDueDate: input.dueDate ?? null,
        baseStartDate: startDate,
        occurrenceDate: date,
      }),
      id,
      isException: false,
      recurrence: index === 0 ? recurrence : null,
      seriesMasterId: input.id,
      startDate: date,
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
  const baseDueDate = input.dueDate ?? task.dueDate;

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
    startDate: date,
    startTime: input.startTime ?? task.startTime,
    status: "todo",
    title: input.title ?? task.title,
    userId: params.userId,
  }));
}

/** A series occurrence with a start date, which "following" edits need. */
type DatedSeriesTask = TaskSelect & {
  seriesMasterId: string;
  startDate: Temporal.PlainDate;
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
  const taskRows = buildOccurrenceRowsFromTask({
    input,
    occurrenceDates: generateOccurrences(input.recurrence, task.startDate),
    seriesMasterId,
    seriesStartDate: task.startDate,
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
  const seriesStartDate = input.startDate ?? task.startDate;
  if (!seriesStartDate) {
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
// Subtasks (documents/state.md, "Subtasks")
// ============================================================================

/**
 * Fails unless `subtask` can go under `parentTaskId`: one of the user's
 * tasks, one level deep, neither side repeating, with dates that hold the
 * subtask's.
 */
const checkSubtask = Effect.fn("checkSubtask")(function* (
  userId: string,
  parentTaskId: string,
  subtask: {
    dueDate: Temporal.PlainDate | null;
    hasSubtasks: boolean;
    id?: string;
    repeats: boolean;
    startDate: Temporal.PlainDate | null;
  }
) {
  const [parent] = yield* dbSelectById(userId, parentTaskId);
  let message: string | undefined;
  if (!parent || parent.id === subtask.id) {
    message = "Parent task not found.";
  } else if (parent.parentTaskId || subtask.hasSubtasks) {
    message =
      "Subtasks are one level deep: a subtask can't have subtasks of its own.";
  } else if (parent.seriesMasterId || subtask.repeats) {
    message = "Repeating tasks can't have subtasks or be one.";
  } else if (!isSubtaskInsideParent(subtask, parent)) {
    message = `A subtask's dates must be within its parent's (${parent.startDate ?? "no start"} to ${parent.dueDate ?? "no due date"}).`;
  }
  if (message) {
    return yield* Effect.fail(new InvalidTaskError({ message }));
  }
});

/**
 * Holds an edit to the subtask rules before it's written, where `next` is the
 * task as the edit leaves it. Moves or finishes the task's subtasks when
 * `options` ask, and returns the IDs of those it changed.
 */
const applySubtaskRules = Effect.fn("applySubtaskRules")(function* (
  userId: string,
  next: Pick<
    TaskSelect,
    "dueDate" | "id" | "parentTaskId" | "startDate" | "status"
  >,
  repeats: boolean,
  options: { completeOpenSubtasks?: boolean; moveSubtasksInside?: boolean }
) {
  const subtasks = yield* dbSelect(userId, { parentTaskId: next.id });
  if (next.parentTaskId) {
    yield* checkSubtask(userId, next.parentTaskId, {
      ...next,
      hasSubtasks: subtasks.length > 0,
      repeats,
    });
  }
  if (subtasks.length > 0 && repeats) {
    return yield* Effect.fail(
      new InvalidTaskError({
        message: "Repeating tasks can't have subtasks or be one.",
      })
    );
  }
  const outside = subtasks.filter(
    (subtask) => !isSubtaskInsideParent(subtask, next)
  );
  if (outside.length > 0 && !options.moveSubtasksInside) {
    return yield* Effect.fail(
      new InvalidTaskError({
        message: `The new dates would leave subtasks outside them: ${outside.map(({ title }) => title).join(", ")}. Send moveSubtasksInside: true to move them inside, or keep the old dates.`,
      })
    );
  }
  const finish = options.completeOpenSubtasks && next.status === "done";
  const changed: string[] = [];
  for (const subtask of subtasks) {
    const edit: TaskUpdate = {
      ...(outside.includes(subtask) && moveSubtaskInsideParent(subtask, next)),
      ...(finish &&
        subtask.status !== "done" && {
          completedAt: Temporal.Now.instant(),
          status: "done",
        }),
    };
    if (Object.keys(edit).length > 0) {
      yield* dbUpdate(userId, subtask.id, edit);
      changed.push(subtask.id);
    }
  }
  return changed;
});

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
      const { id = uuidv7(), tagIds, ...unsafeTaskInput } = input;
      const made = yield* dbSelectMade(userId, id);
      if (made.length > 0) {
        // Sent again, after its answer was lost.
        return made;
      }
      const taskInput = {
        ...stripSystemManagedTaskFields(unsafeTaskInput),
        id,
        completedAt: input.status === "done" ? Temporal.Now.instant() : null,
      };
      const normalizedTagIds = yield* resolveTagIdsForUser(userId, tagIds);
      if (taskInput.parentTaskId) {
        yield* checkSubtask(userId, taskInput.parentTaskId, {
          dueDate: taskInput.dueDate ?? null,
          hasSubtasks: false,
          repeats: Boolean(taskInput.recurrence),
          startDate: taskInput.startDate ?? null,
        });
      }

      let rows: TaskInsertRow[] = [{ ...taskInput, userId }];
      if (taskInput.recurrence) {
        if (!taskInput.startDate) {
          return yield* Effect.fail(
            new InvalidTaskError({
              message: "Recurring tasks require a startDate",
            })
          );
        }
        rows = buildRecurringTaskRows(
          userId,
          taskInput,
          taskInput.recurrence,
          taskInput.startDate
        );
      }

      const db = yield* Database;
      const ids = rows.map((row) => row.id);
      // Together, as a create sent again returns the tasks it finds. Queries
      // made inside a transaction's effect join it.
      yield* db
        .transaction(() =>
          Effect.andThen(
            dbInsert(rows),
            insertTaskTagsForTasks(ids, normalizedTagIds ?? [])
          )
        )
        .pipe(Effect.orDie);
      return yield* dbSelectByIdsWithTags(userId, ids);
    });

    const updateTask = Effect.fn("TaskService.updateTask")(function* (
      userId: string,
      taskId: string,
      input: TaskUpdateInput,
      scope: UpdateScope,
      subtaskOptions: {
        completeOpenSubtasks?: boolean;
        moveSubtasksInside?: boolean;
      }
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
      const dbInput = {
        ...completedAtChange(task.status, rest.status, Temporal.Now.instant()),
        ...rest,
      };
      // New tags count too, though they're in a table of their own.
      const isEdited = Object.values(input).some(
        (value) => value !== undefined
      );
      const normalizedTagIds = yield* resolveTagIdsForUser(userId, tagIds);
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
      const changedSubtaskIds = yield* applySubtaskRules(
        userId,
        { ...task, ...dbInput, id: taskId },
        Boolean(task.seriesMasterId || dbInput.recurrence),
        subtaskOptions
      );

      let updatedTasks: TaskSelect[];
      if (task.seriesMasterId && scope === "following") {
        updatedTasks = yield* updateFollowing(
          userId,
          task,
          dbInput,
          recurrenceChanged
        );
      } else if (!task.seriesMasterId && dbInput.recurrence) {
        updatedTasks = yield* convertToRecurring(userId, task, dbInput);
      } else if (isEdited) {
        // Edit this task alone, marked as an exception to its series.
        updatedTasks = yield* dbUpdate(userId, taskId, {
          ...dbInput,
          isException: true,
        });
      } else {
        updatedTasks = [task];
      }

      const tagIdsToSet =
        normalizedTagIds ??
        (carriedTagIds.length > 0 ? carriedTagIds : undefined);
      if (tagIdsToSet !== undefined) {
        yield* replaceTaskTagsForTasks(
          updatedTasks.map((updated) => updated.id),
          tagIdsToSet
        );
      }

      return yield* dbSelectByIdsWithTags(userId, [
        ...updatedTasks.map((updatedTask) => updatedTask.id),
        ...changedSubtaskIds,
      ]);
    });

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

      // Nothing follows an occurrence with no date.
      if (!(task.seriesMasterId && task.startDate) || scope === "this") {
        yield* dbDelete(userId, taskId);
        return;
      }

      // scope=following: delete this task and all future tasks in series
      yield* dbDeleteBySeriesFrom(userId, task.seriesMasterId, task.startDate);
    });

    /**
     * Puts deleted tasks back as they were: all that aren't there, or none.
     * One is there when this is sent again after its answer was lost, or when
     * its delete wasn't saved.
     */
    const restoreTasks = Effect.fn("TaskService.restoreTasks")(function* (
      userId: string,
      tasks: readonly RestoredTask[]
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      const there = yield* dbSelectByIdsWithTags(
        userId,
        tasks.map(({ id }) => id)
      );
      // A task before its subtasks.
      const inOrder = tasks
        .filter(({ id }) => !there.some((task) => task.id === id))
        .sort(
          (a, b) =>
            Number(a.parentTaskId !== null) - Number(b.parentTaskId !== null)
        );
      const db = yield* Database;
      yield* db
        .transaction(() =>
          Effect.gen(function* () {
            for (const { tags, ...task } of inOrder) {
              if (task.parentTaskId) {
                // Its parent can be gone since, or have other dates.
                yield* checkSubtask(userId, task.parentTaskId, {
                  ...task,
                  hasSubtasks: false,
                  repeats: Boolean(task.seriesMasterId || task.recurrence),
                });
              }
              yield* dbInsert([{ ...task, userId }]);
              const tagIds = yield* resolveTagIdsForUser(
                userId,
                tags.map(({ id }) => id)
              );
              yield* insertTaskTagsForTasks([task.id], tagIds ?? []);
            }
          })
        )
        .pipe(Effect.catchTag("SqlError", Effect.die));
    });

    /** Puts the parent's subtasks in the order of `subtaskIds`. */
    const reorderSubtasks = Effect.fn("TaskService.reorderSubtasks")(function* (
      userId: string,
      parentTaskId: string,
      subtaskIds: readonly string[]
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      yield* Effect.annotateCurrentSpan("taskId", parentTaskId);
      const db = yield* Database;
      for (const [index, subtaskId] of subtaskIds.entries()) {
        yield* db
          .update(taskTable)
          .set({
            // Below zero, so a subtask added later, at 0, comes after these.
            subtaskPosition: index - subtaskIds.length,
            // Kept, or the reorder would move undated subtasks to the top of
            // the Inbox, which lists the latest updated first.
            updatedAt: sql`${taskTable.updatedAt}`,
          })
          .where(
            and(
              eq(taskTable.id, subtaskId),
              eq(taskTable.parentTaskId, parentTaskId),
              eq(taskTable.userId, userId)
            )
          )
          .pipe(Effect.orDie);
      }
    });

    return {
      createTask,
      deleteTask,
      getTask,
      listTasks,
      reorderSubtasks,
      restoreTasks,
      updateTask,
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make).pipe(
    Layer.provide(DatabaseLive)
  );
}
