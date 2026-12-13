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
import { and, asc, EmptyFilter, eq, gte, inArray } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { generateOccurrences } from "../../lib/recurrence";
import type { BlockChange, BlockSlot } from "./block-writes";
import {
  addBlock,
  blockTaskId,
  changeTaskBlocks,
  deleteBlock,
  hasBlocks,
  moveOpenBlock,
  splitInto,
  updateBlock,
} from "./block-writes";
import type { DeleteScope, TaskListParams, UpdateScope } from "./contract";
import { completedAtChange } from "./contract";
import { InvalidTaskError, TaskNotFoundError } from "./errors";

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

/** Every task the API returns carries its tags and blocks, blocks earliest first. */
const taskRelations = {
  blocks: {
    columns: {
      durationMinutes: true,
      id: true,
      startDate: true,
      startTime: true,
      workedMinutes: true,
    },
    orderBy: { startDate: "asc", startTime: "asc", id: "asc" },
  },
  tags: true,
} as const;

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
        with: taskRelations,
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
        with: taskRelations,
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

type SlotFields = Pick<
  TaskUpdate,
  "durationMinutes" | "startDate" | "startTime"
>;

/**
 * The edit's start date, start time and length that differ from the task's,
 * and the rest of the edit. Editors send unchanged fields too.
 */
function splitSlotChange<T extends SlotFields>(
  task: TaskSelect,
  input: T
): { rest: Omit<T, keyof SlotFields>; slot: SlotFields } {
  const { durationMinutes, startDate, startTime, ...rest } = input;
  const slot: SlotFields = {};
  if (
    durationMinutes !== undefined &&
    durationMinutes !== task.durationMinutes
  ) {
    slot.durationMinutes = durationMinutes;
  }
  if (
    startDate !== undefined &&
    !(startDate && task.startDate
      ? Temporal.PlainDate.from(startDate).equals(task.startDate)
      : startDate === task.startDate)
  ) {
    slot.startDate = startDate;
  }
  if (
    startTime !== undefined &&
    !(startTime && task.startTime
      ? Temporal.PlainTime.from(startTime).equals(task.startTime)
      : startTime === task.startTime)
  ) {
    slot.startTime = startTime;
  }
  return { rest, slot };
}

/**
 * Applies an edit to a split task, whose date, time and length are its open
 * block's: a change to them moves that block (documents/task-blocks.md).
 * False when the task isn't split or the edit leaves its slot and
 * recurrence alone, for the ordinary update to apply.
 */
const updateSplitTask = Effect.fn("updateSplitTask")(function* (
  userId: string,
  task: TaskSelect,
  input: TaskUpdateInput
) {
  const touchesSlot =
    input.durationMinutes !== undefined ||
    input.startDate !== undefined ||
    input.startTime !== undefined ||
    Boolean(input.recurrence);
  if (task.seriesMasterId || !touchesSlot || !(yield* hasBlocks(task.id))) {
    return false;
  }
  const { rest, slot } = splitSlotChange(task, input);
  if (Object.keys(slot).length === 0 && !input.recurrence) {
    return false;
  }
  yield* changeTaskBlocks({
    change: moveOpenBlock(slot),
    taskFields: rest,
    taskId: task.id,
    userId,
  });
  return true;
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

/** Writes an edit to a task's own row, its series, or its blocks. */
const applyTaskEdit = Effect.fn("applyTaskEdit")(function* ({
  input,
  recurrenceChanged,
  scope,
  task,
  userId,
}: {
  input: TaskUpdateInput;
  recurrenceChanged: boolean;
  scope: UpdateScope;
  task: TaskSelect;
  userId: string;
}) {
  if (yield* updateSplitTask(userId, task, input)) {
    return [task];
  }
  if (task.seriesMasterId && scope === "following") {
    return yield* updateFollowing(userId, task, input, recurrenceChanged);
  }
  if (!task.seriesMasterId && input.recurrence) {
    return yield* convertToRecurring(userId, task, input);
  }
  if (Object.keys(input).length === 0) {
    return [task];
  }
  // Edit this task alone, marked as an exception to its series.
  return yield* dbUpdate(userId, task.id, { ...input, isException: true });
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
      const { tagIds, ...unsafeTaskInput } = input;
      const taskInput = {
        ...stripSystemManagedTaskFields(unsafeTaskInput),
        completedAt: input.status === "done" ? new Date().toISOString() : null,
      };
      const normalizedTagIds = yield* resolveTagIdsForUser(userId, tagIds);

      // Non-recurring task: simple insert
      if (!taskInput.recurrence) {
        const masterId = uuidv7();
        const tasks = yield* dbInsert([{ ...taskInput, id: masterId, userId }]);
        if (normalizedTagIds) {
          yield* insertTaskTagsForTasks([masterId], normalizedTagIds);
        }
        return yield* dbSelectByIdsWithTags(
          userId,
          tasks.map((task) => task.id)
        );
      }

      // Recurring task: validate and generate occurrences
      if (!taskInput.startDate) {
        return yield* Effect.fail(
          new InvalidTaskError({
            message: "Recurring tasks require a startDate",
          })
        );
      }

      const taskRows = buildRecurringTaskRows(
        userId,
        taskInput,
        taskInput.recurrence,
        taskInput.startDate
      );
      const tasks = yield* dbInsert(taskRows);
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
    });

    const updateTask = Effect.fn("TaskService.updateTask")(function* (
      userId: string,
      taskId: string,
      input: TaskUpdateInput,
      scope: UpdateScope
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
        ...rest,
        ...completedAtChange(
          task.status,
          rest.status,
          new Date().toISOString()
        ),
      };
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

      const updatedTasks = yield* applyTaskEdit({
        input: dbInput,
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

      return yield* dbSelectByIdsWithTags(
        userId,
        updatedTasks.map((updatedTask) => updatedTask.id)
      );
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

    /** Runs a change to a task's blocks and returns the task as it left it. */
    const changeBlocksOf = <E>(
      userId: string,
      taskId: string,
      change: BlockChange<E>
    ) =>
      Effect.gen(function* () {
        yield* changeTaskBlocks({ change, taskId, userId });
        return yield* getTask(userId, taskId);
      });

    const splitTask = Effect.fn("TaskService.splitTask")(function* (
      userId: string,
      taskId: string,
      blocks: BlockSlot[]
    ) {
      yield* Effect.annotateCurrentSpan("taskId", taskId);
      return yield* changeBlocksOf(userId, taskId, splitInto(blocks));
    });

    const addTaskBlock = Effect.fn("TaskService.addTaskBlock")(function* (
      userId: string,
      taskId: string,
      block: BlockSlot,
      confirmOpenBlock: Parameters<typeof addBlock>[1]
    ) {
      yield* Effect.annotateCurrentSpan("taskId", taskId);
      return yield* changeBlocksOf(
        userId,
        taskId,
        addBlock(block, confirmOpenBlock)
      );
    });

    const updateTaskBlock = Effect.fn("TaskService.updateTaskBlock")(function* (
      userId: string,
      blockId: string,
      patch: Parameters<typeof updateBlock>[1]
    ) {
      yield* Effect.annotateCurrentSpan("blockId", blockId);
      const taskId = yield* blockTaskId(userId, blockId);
      return yield* changeBlocksOf(userId, taskId, updateBlock(blockId, patch));
    });

    const deleteTaskBlock = Effect.fn("TaskService.deleteTaskBlock")(function* (
      userId: string,
      blockId: string
    ) {
      yield* Effect.annotateCurrentSpan("blockId", blockId);
      const taskId = yield* blockTaskId(userId, blockId);
      return yield* changeBlocksOf(userId, taskId, deleteBlock(blockId));
    });

    return {
      addTaskBlock,
      createTask,
      deleteTask,
      deleteTaskBlock,
      getTask,
      listTasks,
      splitTask,
      updateTask,
      updateTaskBlock,
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make).pipe(
    Layer.provide(DatabaseLive)
  );
}
