import { Database, DatabaseLive } from "@kompose/db";
import type { TaskTagInsert } from "@kompose/db/schema/tag";
import { tagTable, taskTagTable } from "@kompose/db/schema/tag";
import type {
  ChecklistItem,
  TaskInsert,
  TaskRecurrence,
  TaskSelect,
  TaskUpdate,
} from "@kompose/db/schema/task";
import { taskTable } from "@kompose/db/schema/task";
import { taskBlockTable } from "@kompose/db/schema/task-block";
import { and, asc, EmptyFilter, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { generateOccurrences } from "../../lib/recurrence";
import { blockSchedule, planBlockWrite } from "./blocks";
import { haveSameTexts } from "./checklist";
import type {
  BlockWrite,
  DeleteScope,
  TaskListParams,
  UpdateScope,
} from "./contract";
import { completedAtChange } from "./contract";
import { InvalidTaskError, TaskNotFoundError } from "./errors";
import type { TaskDates } from "./subtasks";
import {
  clampSubtaskDate,
  isSubtaskInsideParent,
  parentRangeMessage,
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

/** Every task the API returns carries its tags and blocks, blocks earliest first. */
const taskRelations = {
  blocks: {
    columns: { taskId: false },
    orderBy: { startDate: "asc", startTime: "asc", id: "asc" },
  },
  tags: true,
} as const;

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
            ? [
                { title: { ilike: text } },
                { description: { ilike: text } },
                {
                  RAW: (task) =>
                    sql`exists (select 1 from jsonb_array_elements(${task.checklist}) item where item->>'text' ilike ${text})`,
                },
              ]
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
  fromDate: Temporal.PlainDate,
  exceptTaskId: string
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
          eq(taskTable.isException, false),
          ne(taskTable.id, exceptTaskId)
        )
      )
      .pipe(Effect.orDie);
  });

const dbUpdateBySeriesFrom = (
  userId: string,
  seriesMasterId: string,
  fromDate: Temporal.PlainDate,
  exceptTaskId: string,
  input: TaskUpdate
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .update(taskTable)
      .set(input)
      .where(
        and(
          eq(taskTable.seriesMasterId, seriesMasterId),
          eq(taskTable.userId, userId),
          gte(taskTable.startDate, fromDate),
          ne(taskTable.id, exceptTaskId)
        )
      )
      .returning()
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

/** A checklist as another occurrence of the series starts with it. */
const unticked = (checklist: ChecklistItem[]) =>
  checklist.map((item) => ({ ...item, done: false }));

/** Build task rows for a recurring series */
function buildRecurringTaskRows(
  userId: string,
  input: TaskInsert,
  recurrence: TaskRecurrence,
  startDate: Temporal.PlainDate
): TaskInsertRow[] {
  const { checklist = [] } = input;
  const masterId = uuidv7();
  const occurrenceDates = generateOccurrences(recurrence, startDate);

  return occurrenceDates.map((date, index) => {
    const id = index === 0 ? masterId : uuidv7();
    return {
      ...input,
      checklist: index === 0 ? checklist : unticked(checklist),
      // Keep the due date offset aligned with each occurrence's start date.
      dueDate: getDueDateForOccurrence({
        baseDueDate: input.dueDate ?? null,
        baseStartDate: startDate,
        occurrenceDate: date,
      }),
      id,
      isException: false,
      recurrence: index === 0 ? recurrence : null,
      seriesMasterId: masterId,
      startDate: date,
      userId,
    };
  });
}

/**
 * Insert rows for more occurrences of the series `master` leads, copied from
 * it as saved. Due dates keep its start-to-due offset.
 */
function buildOccurrenceRows(
  master: TaskSelect,
  masterStartDate: Temporal.PlainDate,
  occurrenceDates: Temporal.PlainDate[]
): TaskInsertRow[] {
  return occurrenceDates.map((date) => ({
    checklist: unticked(master.checklist),
    description: master.description,
    dueDate: getDueDateForOccurrence({
      baseDueDate: master.dueDate,
      baseStartDate: masterStartDate,
      occurrenceDate: date,
    }),
    durationMinutes: master.durationMinutes,
    id: uuidv7(),
    isException: false,
    links: master.links,
    recurrence: null,
    seriesMasterId: master.id,
    startDate: date,
    startTime: master.startTime,
    status: "todo",
    title: master.title,
    userId: master.userId,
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

/**
 * Repeat `task` on a new pattern, or no longer, in place of it and the later
 * occurrences. It leads the new series, from the pattern's first day unless it
 * was changed on its own. Those changed on their own stay on their day, as part
 * of that series, and get no second occurrence beside them.
 */
const regenerateOccurrences = Effect.fn("regenerateOccurrences")(function* (
  userId: string,
  task: DatedSeriesTask,
  input: TaskUpdateInput
) {
  yield* dbDeleteNonExceptionsBySeriesFrom(
    userId,
    task.seriesMasterId,
    task.startDate,
    task.id
  );
  const seriesMasterId = input.recurrence ? task.id : null;
  const kept = yield* dbUpdateBySeriesFrom(
    userId,
    task.seriesMasterId,
    task.startDate,
    task.id,
    // An editor saves the old pattern on an occurrence changed on its own.
    { recurrence: null, seriesMasterId }
  );

  const dates = input.recurrence
    ? generateOccurrences(input.recurrence, task.startDate).filter(
        (date) =>
          date.equals(task.startDate) ||
          !kept.some((row) => row.startDate?.equals(date))
      )
    : [];
  const startDate = task.isException
    ? task.startDate
    : (dates[0] ?? task.startDate);
  const edited = yield* dbUpdate(userId, task.id, {
    ...input,
    dueDate: getDueDateForOccurrence({
      baseDueDate: input.dueDate === undefined ? task.dueDate : input.dueDate,
      baseStartDate: task.startDate,
      occurrenceDate: startDate,
    }),
    seriesMasterId,
    startDate,
  });
  const taskRows = edited.flatMap((master) =>
    buildOccurrenceRows(
      master,
      startDate,
      dates.filter((date) => !date.equals(startDate))
    )
  );
  return taskRows.length > 0
    ? [...edited, ...(yield* dbInsert(taskRows))]
    : edited;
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
      // The apps send the checklist with every edit. Unless its items changed,
      // each occurrence keeps its own.
      if (input.checklist && seriesTask.id !== task.id) {
        update.checklist = haveSameTexts(input.checklist, task.checklist)
          ? seriesTask.checklist
          : unticked(input.checklist);
      }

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
  const additionalRows = updatedMaster.flatMap((master) =>
    buildOccurrenceRows(master, seriesStartDate, occurrenceDates.slice(1))
  );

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
  // apply to the series.
  const { completedAt, status, ...seriesInput } = input;
  let selected = task;
  if (status && status !== task.status) {
    selected = { ...task, isException: true };
    yield* dbUpdate(userId, task.id, {
      completedAt,
      isException: true,
      status,
    });
  }
  return recurrenceChanged
    ? yield* regenerateOccurrences(userId, selected, seriesInput)
    : yield* updateSeriesWithScaledDates(userId, selected, seriesInput);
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

// Copies the schedule from the blocks as saved: another client may have
// changed them since the check.
const copyScheduleFromBlocks = Effect.fn("copyScheduleFromBlocks")(function* (
  userId: string,
  taskId: string,
  edit: TaskUpdate
) {
  const saved = yield* getTask(userId, taskId);
  const { blocks, ...slot } = blockSchedule(saved.blocks);
  const [updated] = yield* dbUpdate(userId, taskId, { ...edit, ...slot });
  return { ...saved, ...updated, blocks };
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
  subtask: TaskDates & {
    hasSubtasks: boolean;
    id?: string;
    repeats: boolean;
  }
) {
  const [parent] = yield* dbSelectByIdsWithTags(userId, [parentTaskId]);
  let message: string | undefined;
  if (!parent || parent.id === subtask.id) {
    message = "Parent task not found.";
  } else if (parent.parentTaskId || subtask.hasSubtasks) {
    message =
      "Subtasks are one level deep: a subtask can't have subtasks of its own.";
  } else if (parent.seriesMasterId || subtask.repeats) {
    message = "Repeating tasks can't have subtasks or be one.";
  } else if (!isSubtaskInsideParent(subtask, parent)) {
    message = parentRangeMessage(parent);
  }
  if (message) {
    return yield* Effect.fail(new InvalidTaskError({ message }));
  }
});

const moveOpenBlocks = Effect.fn("moveOpenBlocks")(function* (
  taskId: string,
  parent: TaskDates
) {
  const db = yield* Database;
  const blocks = yield* db.query.taskBlockTable
    .findMany({
      columns: { id: true, startDate: true },
      where: { taskId, done: false },
    })
    .pipe(Effect.orDie);
  for (const block of blocks) {
    const startDate = clampSubtaskDate(block.startDate, parent);
    if (startDate.equals(block.startDate)) {
      continue;
    }
    yield* db
      .update(taskBlockTable)
      .set({ startDate })
      .where(
        and(eq(taskBlockTable.id, block.id), eq(taskBlockTable.done, false))
      )
      .pipe(Effect.orDie);
  }
});

/**
 * Holds an edit, or a write to the task's blocks, to the subtask rules before
 * it's written, where `next` is the task as the write leaves it. Moves or
 * finishes the task's subtasks when `options` ask, and returns the IDs of
 * those it changed.
 */
const applySubtaskRules = Effect.fn("applySubtaskRules")(function* (
  userId: string,
  next: TaskDates &
    Pick<TaskSelect, "id" | "parentTaskId" | "status" | "title">,
  repeats: boolean,
  options?: {
    completeOpenSubtasks?: boolean;
    moveSubtasksInside?: boolean;
    now: Temporal.Instant;
  }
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
  if (outside.length > 0 && !options?.moveSubtasksInside) {
    return yield* Effect.fail(
      new InvalidTaskError({
        message: parentRangeMessage(next, outside),
      })
    );
  }
  if (!(options?.completeOpenSubtasks || options?.moveSubtasksInside)) {
    return [];
  }
  const finish = options.completeOpenSubtasks && next.status === "done";
  const completion: TaskUpdate = {
    completedAt: options.now,
    status: "done",
    updatedAt: options.now,
  };
  const toComplete: string[] = [];
  const changed: string[] = [];
  for (const subtask of subtasks) {
    const complete = finish && subtask.status !== "done";
    if (outside.includes(subtask)) {
      yield* moveOpenBlocks(subtask.id, next);
      yield* copyScheduleFromBlocks(userId, subtask.id, {
        ...(complete ? completion : { updatedAt: options.now }),
        dueDate: clampSubtaskDate(subtask.dueDate, next),
        startDate: clampSubtaskDate(subtask.startDate, next),
      });
      changed.push(subtask.id);
    } else if (complete) {
      toComplete.push(subtask.id);
    }
  }
  if (toComplete.length > 0) {
    const db = yield* Database;
    // A delete locks the parent, then cascades in any child order. Lock
    // the parent first, then siblings by ID to agree with other batches.
    const parentId = db
      .select({ id: taskTable.id })
      .from(taskTable)
      .where(and(eq(taskTable.id, next.id), eq(taskTable.userId, userId)))
      .for("key share");
    const eligible = db
      .select({ id: taskTable.id })
      .from(taskTable)
      .where(
        and(
          inArray(taskTable.id, toComplete),
          eq(taskTable.userId, userId),
          eq(taskTable.parentTaskId, parentId),
          ne(taskTable.status, "done")
        )
      )
      .orderBy(asc(taskTable.id))
      .for("no key update");
    const completed = yield* db
      .update(taskTable)
      .set(completion)
      .where(inArray(taskTable.id, eligible))
      .returning({ id: taskTable.id })
      .pipe(Effect.orDie);
    changed.push(...completed.map(({ id }) => id));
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

    const createTask = Effect.fn("TaskService.createTask")(function* (
      userId: string,
      input: TaskInsertInput
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      const { tagIds, ...unsafeTaskInput } = input;
      const taskInput = {
        ...stripSystemManagedTaskFields(unsafeTaskInput),
        completedAt: input.status === "done" ? Temporal.Now.instant() : null,
      };
      const normalizedTagIds = yield* resolveTagIdsForUser(userId, tagIds);
      if (taskInput.parentTaskId) {
        yield* checkSubtask(userId, taskInput.parentTaskId, {
          blocks: [],
          dueDate: taskInput.dueDate ?? null,
          hasSubtasks: false,
          repeats: Boolean(taskInput.recurrence),
          startDate: taskInput.startDate ?? null,
        });
      }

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
      scope: UpdateScope,
      subtaskOptions: {
        completeOpenSubtasks?: boolean;
        moveSubtasksInside?: boolean;
      }
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      yield* Effect.annotateCurrentSpan("taskId", taskId);
      yield* Effect.annotateCurrentSpan("scope", scope);
      const task = yield* getTask(userId, taskId);

      const { createdAt: _createdAt, tagIds, ...rest } = input;
      const now = Temporal.Now.instant();
      const dbInput = {
        ...rest,
        ...completedAtChange(task.status, rest.status, now),
      };
      // A task with blocks is scheduled by them (documents/task-blocks.md).
      if (
        task.blocks.length > 0 &&
        [
          rest.durationMinutes,
          rest.recurrence,
          rest.startDate,
          rest.startTime,
        ].some((value) => value !== undefined)
      ) {
        return yield* Effect.fail(
          new InvalidTaskError({
            message:
              "This task is scheduled by its blocks, so its start, length and repeat can't be set here. Move or resize a block instead (tasks.updateBlock, or update_task_block over MCP).",
          })
        );
      }
      const normalizedTagIds = yield* resolveTagIdsForUser(userId, tagIds);
      const recurrenceChanged =
        scope === "following" &&
        (yield* changesSeriesRecurrence(userId, task, dbInput));

      const changedSubtaskIds = yield* applySubtaskRules(
        userId,
        { ...task, ...dbInput, id: taskId },
        Boolean(task.seriesMasterId || dbInput.recurrence),
        { ...subtaskOptions, now }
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
      } else {
        // Edit this task alone, marked as an exception to its series. Tags
        // alone don't mark it: tagging every day of a series one by one must
        // not keep them all when its pattern changes.
        updatedTasks = yield* dbUpdate(userId, taskId, {
          ...dbInput,
          updatedAt: dbInput.updatedAt ?? now,
          ...(Object.keys(dbInput).length > 0 && { isException: true }),
        });
      }

      // The occurrences a new pattern adds get this task's tags, unless the
      // edit sets them.
      const tagIdsToSet =
        normalizedTagIds ??
        (recurrenceChanged ? task.tags.map((tag) => tag.id) : undefined);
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

    const writeBlocks = Effect.fn("TaskService.writeBlocks")(function* (
      userId: string,
      input: BlockWrite
    ) {
      const { taskId } = input;
      yield* Effect.annotateCurrentSpan("taskId", taskId);
      const task = yield* getTask(userId, taskId);
      const plan = planBlockWrite(task, input);
      if (typeof plan === "string") {
        return yield* Effect.fail(new InvalidTaskError({ message: plan }));
      }
      yield* applySubtaskRules(
        userId,
        { ...task, ...plan.schedule },
        // Doesn't repeat: a repeating task can't have blocks.
        false
      );
      const db = yield* Database;
      if (plan.insert) {
        yield* db
          .insert(taskBlockTable)
          .values(plan.insert.map((block) => ({ ...block, taskId })))
          .pipe(Effect.orDie);
      } else if ("blockId" in input) {
        const write =
          "block" in input
            ? db.update(taskBlockTable).set(input.block)
            : db.delete(taskBlockTable);
        yield* write
          .where(
            and(
              eq(taskBlockTable.id, input.blockId),
              eq(taskBlockTable.taskId, taskId)
            )
          )
          .pipe(Effect.orDie);
      }
      return yield* copyScheduleFromBlocks(userId, taskId, {
        updatedAt: Temporal.Now.instant(),
      });
    });

    return {
      createTask,
      deleteTask,
      getTask,
      listTasks,
      reorderSubtasks,
      updateTask,
      writeBlocks,
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make).pipe(
    Layer.provide(DatabaseLive)
  );
}
