import { Database, DatabaseLive } from "@kompose/db";
import type { TaskTagInsert } from "@kompose/db/schema/tag";
import { tagTable, taskTagTable } from "@kompose/db/schema/tag";
import type {
  TaskInsert,
  TaskSelect,
  TaskUpdate,
} from "@kompose/db/schema/task";
import { taskTable } from "@kompose/db/schema/task";
import {
  and,
  asc,
  between,
  EmptyFilter,
  eq,
  gte,
  inArray,
  sql,
} from "drizzle-orm";
import { Context, Effect, Layer } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import type { DeleteScope, TaskListParams, UpdateScope } from "./contract";
import { completedAtChange } from "./contract";
import { InvalidTaskError, TaskNotFoundError } from "./errors";
import type { DatedSeriesTask, TaskInsertRow, TaskUpdateInput } from "./series";
import {
  dayIdRange,
  followingUpdater,
  isDatedSeriesTask,
  isSameRecurrence,
  startSeries,
} from "./series";
import { isSubtaskInsideParent, moveSubtaskInsideParent } from "./subtasks";

type SystemManagedTaskField = "createdAt" | "updatedAt";
type TaskInsertInput = Omit<TaskInsert, "createdAt" | "updatedAt"> & {
  createdAt?: never;
  tagIds?: string[];
  updatedAt?: never;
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

/**
 * The task, locked until the transaction ends: an update sent twice at once
 * would otherwise make the days of a new repeat twice. "share" is for a task
 * that is only read: it waits for an update and holds one off, but not another
 * "share".
 */
const dbLockById = (
  userId: string,
  taskId: string,
  strength: "no key update" | "share" = "no key update"
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .select()
      .from(taskTable)
      .where(and(eq(taskTable.id, taskId), eq(taskTable.userId, userId)))
      .for(strength)
      .pipe(Effect.orDie);
  });

/**
 * The days of a series from `fromDate` on, locked until the transaction ends,
 * always in one order. Two devices that change the series from different days
 * would otherwise each hold a day the other waits for, and one of them would
 * fail.
 */
const dbLockSeriesFrom = (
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
      .orderBy(asc(taskTable.startDate), asc(taskTable.id))
      .for("no key update")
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

/**
 * `dbLockById` for a save or delete. For "this and following" it locks the days
 * first, in their order: another day on the task's own date can come before it.
 * The task is read again after that, as it can have a new series by then.
 */
const dbLockForScope = (
  userId: string,
  taskId: string,
  scope: DeleteScope | UpdateScope
) =>
  Effect.gen(function* () {
    if (scope === "following") {
      const [task] = yield* dbSelectById(userId, taskId);
      if (task && isDatedSeriesTask(task)) {
        yield* dbLockSeriesFrom(userId, task.seriesMasterId, task.startDate);
      }
    }
    return yield* dbLockById(userId, taskId);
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

/** One of the days made with this `newDaysId`: in this series, or of any user. */
const dbSelectDayMadeWith = (
  newDaysId: string | undefined,
  seriesMasterId?: string
) =>
  Effect.gen(function* () {
    if (!newDaysId) {
      return;
    }
    const db = yield* Database;
    const [day] = yield* db
      .select()
      .from(taskTable)
      .where(
        and(
          between(taskTable.id, ...dayIdRange(newDaysId)),
          seriesMasterId
            ? eq(taskTable.seriesMasterId, seriesMasterId)
            : undefined
        )
      )
      .limit(1)
      .pipe(Effect.orDie);
    return day;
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
    if (input.recurrence === undefined) {
      return false;
    }
    const comparableRecurrence = yield* resolveComparableRecurrence(
      userId,
      task
    );
    return !isSameRecurrence(input.recurrence, comparableRecurrence);
  });

/** Update a recurring series by scaling date/time offsets across occurrences. */
const updateSeriesWithScaledDates = Effect.fn("updateSeriesWithScaledDates")(
  function* (userId: string, task: DatedSeriesTask, input: TaskUpdateInput) {
    const seriesTasks = yield* dbLockSeriesFrom(
      userId,
      task.seriesMasterId,
      task.startDate
    );

    const updateFor = followingUpdater(task, input);
    const updatedTasks: TaskSelect[] = [];

    for (const seriesTask of seriesTasks) {
      const update = updateFor(seriesTask);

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

/**
 * `startSeries` with a `newDaysId` whose IDs are free: the one sent, unless
 * tasks have such IDs already, or one made here.
 */
const startSeriesWithFreeIds = Effect.fn("startSeriesWithFreeIds")(function* (
  task: TaskInsertRow,
  input: TaskUpdateInput,
  newDaysId = uuidv7()
) {
  const taken = yield* dbSelectDayMadeWith(newDaysId);
  const series = startSeries(task, input, taken ? uuidv7() : newDaysId);
  if (!series) {
    return yield* Effect.fail(
      new InvalidTaskError({ message: "Recurring tasks require a startDate" })
    );
  }
  return series;
});

/** Makes a task the first day of a new series. */
const convertToRecurring = Effect.fn("convertToRecurring")(function* (
  userId: string,
  task: TaskSelect,
  input: TaskUpdateInput,
  newDaysId?: string
) {
  const series = yield* startSeriesWithFreeIds(task, input, newDaysId);
  const updatedMaster = yield* dbUpdate(userId, task.id, series.change);
  return series.later.length > 0
    ? [...updatedMaster, ...(yield* dbInsert(series.later))]
    : updatedMaster;
});

/**
 * Give this occurrence a new pattern, or none, in place of its series' later
 * occurrences. Exceptions among those stay.
 */
const changeRepeat = Effect.fn("changeRepeat")(function* (
  userId: string,
  task: DatedSeriesTask,
  input: TaskUpdateInput,
  newDaysId?: string
) {
  // First out of its series, so that it isn't deleted with the later ones.
  yield* dbUpdate(userId, task.id, { seriesMasterId: null });
  yield* dbDeleteNonExceptionsBySeriesFrom(
    userId,
    task.seriesMasterId,
    task.startDate
  );
  return input.recurrence
    ? yield* convertToRecurring(userId, task, input, newDaysId)
    : yield* dbUpdate(userId, task.id, { ...input, seriesMasterId: null });
});

/** Handle scope=following update for recurring task */
const updateFollowing = Effect.fn("updateFollowing")(function* (
  userId: string,
  task: TaskSelect,
  input: TaskUpdateInput,
  recurrenceChanged: boolean,
  newDaysId?: string
) {
  // Without a start date there is no "following"; edit this occurrence alone.
  if (!isDatedSeriesTask(task)) {
    return yield* dbUpdate(userId, task.id, { ...input, isException: true });
  }

  if (recurrenceChanged) {
    return yield* changeRepeat(userId, task, input, newDaysId);
  }

  // Completion belongs to the selected occurrence, even when its edits
  // apply to the series.
  const updatedTasks = yield* updateSeriesWithScaledDates(userId, task, input);
  const { completedAt, status } = input;
  if (status !== undefined && status !== task.status) {
    yield* dbUpdate(userId, task.id, { completedAt, status });
  }
  return updatedTasks;
});

/**
 * Saves all of an effect's writes or none, so that a second try starts from
 * how things were. Queries made inside a transaction's effect join it.
 */
const inTransaction = <A, E, R>(save: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .transaction(() => save)
      .pipe(Effect.catchTag("SqlError", Effect.die));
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
    currentParentId: string | null;
    dueDate: Temporal.PlainDate | null;
    hasSubtasks: boolean;
    id?: string;
    repeats: boolean;
    startDate: Temporal.PlainDate | null;
  }
) {
  // Locked if it's a new parent, or it could be deleted or start to repeat
  // before the subtask is saved. Not on other edits of a subtask: marking a
  // parent done with its subtasks locks them the other way round.
  const [parent] = yield* parentTaskId === subtask.currentParentId
    ? dbSelectById(userId, parentTaskId)
    : dbLockById(userId, parentTaskId, "share");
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
  > & { currentParentId: string | null },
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
          currentParentId: null,
          dueDate: taskInput.dueDate ?? null,
          hasSubtasks: false,
          repeats: Boolean(taskInput.recurrence),
          startDate: taskInput.startDate ?? null,
        });
      }

      const task: TaskInsertRow = { ...taskInput, userId };
      const { recurrence } = taskInput;
      const { change, later } = recurrence
        ? yield* startSeriesWithFreeIds(
            { ...task, seriesMasterId: id },
            { recurrence },
            id
          )
        : { change: {}, later: [] };
      const rows = [{ ...task, ...change }, ...later];

      const ids = rows.map((row) => row.id);
      yield* dbInsert(rows);
      yield* insertTaskTagsForTasks(ids, normalizedTagIds ?? []);
      return yield* dbSelectByIdsWithTags(userId, ids);
    }, inTransaction);

    const updateTask = Effect.fn("TaskService.updateTask")(function* (
      userId: string,
      taskId: string,
      input: TaskUpdateInput,
      scope: UpdateScope,
      options: {
        completeOpenSubtasks?: boolean;
        moveSubtasksInside?: boolean;
        newDaysId?: string;
      }
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      yield* Effect.annotateCurrentSpan("taskId", taskId);
      yield* Effect.annotateCurrentSpan("scope", scope);
      // Get the task to check if it's recurring
      const [task] = yield* dbLockForScope(userId, taskId, scope);

      if (!task) {
        return yield* Effect.fail(new TaskNotFoundError({ taskId }));
      }
      if (yield* dbSelectDayMadeWith(options.newDaysId, taskId)) {
        // Sent again, after its answer was lost.
        return yield* dbSelectMade(userId, taskId);
      }

      const { createdAt: _createdAt, tagIds, ...rest } = input;
      const dbInput = {
        ...rest,
        ...completedAtChange(task.status, rest.status, Temporal.Now.instant()),
      };
      const hasDbUpdates = Object.keys(dbInput).length > 0;
      const normalizedTagIds = yield* resolveTagIdsForUser(userId, tagIds);
      const recurrenceChanged =
        scope === "following" &&
        (yield* changesSeriesRecurrence(userId, task, dbInput));
      const changedSubtaskIds = yield* applySubtaskRules(
        userId,
        {
          ...task,
          ...dbInput,
          currentParentId: task.parentTaskId,
          id: taskId,
        },
        Boolean(task.seriesMasterId || dbInput.recurrence),
        options
      );

      let updatedTasks: TaskSelect[];
      if (task.seriesMasterId && scope === "following") {
        updatedTasks = yield* updateFollowing(
          userId,
          task,
          dbInput,
          recurrenceChanged,
          options.newDaysId
        );
      } else if (!task.seriesMasterId && dbInput.recurrence) {
        updatedTasks = yield* convertToRecurring(
          userId,
          task,
          dbInput,
          options.newDaysId
        );
      } else if (hasDbUpdates) {
        // Edit this task alone, marked as an exception to its series.
        updatedTasks = yield* dbUpdate(userId, taskId, {
          ...dbInput,
          isException: true,
        });
      } else {
        updatedTasks = [task];
      }

      let tagIdsToSet = normalizedTagIds;
      const hasNewDays =
        dbInput.recurrence && (recurrenceChanged || !task.seriesMasterId);
      if (tagIdsToSet === undefined && hasNewDays) {
        const [tagged] = yield* dbSelectByIdsWithTags(userId, [taskId]);
        tagIdsToSet = tagged?.tags.map((tag) => tag.id);
      }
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
    }, inTransaction);

    const deleteTask = Effect.fn("TaskService.deleteTask")(function* (
      userId: string,
      taskId: string,
      scope: DeleteScope
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      yield* Effect.annotateCurrentSpan("taskId", taskId);
      yield* Effect.annotateCurrentSpan("scope", scope);
      // Locked, so that days a repeat change is just making are deleted too.
      const [task] = yield* dbLockForScope(userId, taskId, scope);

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
    }, inTransaction);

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
      updateTask,
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make).pipe(
    Layer.provide(DatabaseLive)
  );
}
