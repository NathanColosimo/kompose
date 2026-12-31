import { Database, DatabaseLive } from "@kompose/db";
import type { relations } from "@kompose/db/schema/relations";
import type { TaskTagInsert } from "@kompose/db/schema/tag";
import { tagTable, taskTagTable } from "@kompose/db/schema/tag";
import type {
  TaskInsert,
  TaskRecurrence,
  TaskSelect,
  TaskUpdate,
} from "@kompose/db/schema/task";
import { taskTable } from "@kompose/db/schema/task";
import { taskBlockTable } from "@kompose/db/schema/task-block";
import type { RelationsFilter } from "drizzle-orm";
import { and, EmptyFilter, eq, inArray, sql } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { missingWords, taskTexts } from "../../lib/text-search";
import { blockSchedule, planBlockWrite } from "./blocks";
import { completedAtChange } from "./completion";
import type {
  BlockWrite,
  ChecklistItem,
  DeleteScope,
  TaskListParams,
  UpdateScope,
} from "./contract";
import { InvalidTaskError, TaskNotFoundError } from "./errors";
import type { SeriesChange, SeriesRow } from "./series";
import {
  changedFields,
  dayId,
  dayInId,
  editFollowing,
  endSeries,
  listedTasks,
  repeatDays,
  startSeries,
} from "./series";
import type { TaskDates } from "./subtasks";
import {
  clampSubtaskDate,
  isSubtaskInsideParent,
  parentRangeMessage,
  subtaskBounds,
} from "./subtasks";

type TaskInsertRow = typeof taskTable.$inferInsert;

type SystemManagedTaskField = "createdAt" | "updatedAt";
type TaskInsertInput = Omit<TaskInsert, SystemManagedTaskField | "userId"> & {
  createdAt?: never;
  id?: string;
  parentChecklist?: ChecklistItem[];
  tagIds?: string[];
  updatedAt?: never;
};
type TaskUpdateInput = Omit<TaskUpdate, "createdAt" | "updatedAt"> & {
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

/** Every task the API returns carries its tags and blocks, blocks earliest first. */
const taskRelations = {
  blocks: {
    columns: { taskId: false },
    orderBy: { startDate: "asc", startTime: "asc", id: "asc" },
  },
  tags: true,
} as const;

/** A condition on the stored tasks, in Drizzle's `where` form. */
export type TaskFilter = RelationsFilter<
  (typeof relations)["taskTable"],
  typeof relations
>;

/**
 * The user's stored tasks and rules with their tags, in the order every list
 * shows them: newest first, each with its subtasks under it. Params left
 * unset don't filter (Drizzle needs `EmptyFilter` there; `undefined` throws).
 * What a rule's days can differ in is left to `listedTasks`. `filter` never
 * leaves out a rule. The second `OR` branch needs its `isNull`: Drizzle drops
 * a branch of only `EmptyFilter`s, which would leave out every other task.
 */
const dbSelect = (
  userId: string,
  params: TaskListParams,
  filter?: TaskFilter
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db.query.taskTable
      .findMany({
        orderBy: (task, { desc }) => [
          desc(
            sql`coalesce((select parent.created_at from ${taskTable} parent where parent.id = ${task.parentTaskId}), ${task.createdAt})`
          ),
          sql`coalesce(${task.parentTaskId}, ${task.id})`,
          sql`${task.parentTaskId} is not null`,
          task.subtaskPosition,
          task.createdAt,
        ],
        where: {
          OR: [
            { recurrence: { isNotNull: true } },
            {
              AND: [filter ?? EmptyFilter],
              completedAt: {
                gte: params.completedAtMin ?? EmptyFilter,
                lte: params.completedAtMax ?? EmptyFilter,
              },
              dueDate: {
                gte: params.dueDateMin ?? EmptyFilter,
                lte: params.dueDateMax ?? EmptyFilter,
              },
              recurrence: { isNull: true },
              startDate: {
                gte: params.startDateMin ?? EmptyFilter,
                lte: params.startDateMax ?? EmptyFilter,
              },
              status: params.status?.length
                ? { in: params.status }
                : EmptyFilter,
            },
          ],
          parentTaskId: params.parentTaskId ?? EmptyFilter,
          skipped: false,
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

/** The repeat of each of the user's series, and the IDs of days with a row. */
const readRepeats = (userId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const rows = yield* db.query.taskTable
      .findMany({
        columns: {
          originalDate: true,
          recurrence: true,
          seriesMasterId: true,
        },
        orderBy: { startDate: "asc" },
        where: { seriesMasterId: { isNotNull: true }, userId },
      })
      .pipe(Effect.orDie);
    const repeats = new Map<string | null, TaskRecurrence>();
    const taken = new Set<string>();
    for (const { originalDate, recurrence, seriesMasterId } of rows) {
      if (recurrence) {
        // A series' rules share one pattern, and the last has its end.
        repeats.set(seriesMasterId, recurrence);
      } else if (seriesMasterId && originalDate) {
        taken.add(dayId(seriesMasterId, originalDate));
      }
    }
    return { repeats, taken };
  });

type StoredTask = Effect.Success<ReturnType<typeof dbSelect>>[number];

function withRecurrence(
  tasks: StoredTask[],
  repeats: ReadonlyMap<string | null, TaskRecurrence>
) {
  return tasks.map((task) => ({
    ...task,
    recurrence: repeats.get(task.seriesMasterId) ?? null,
  }));
}

const listTasks = Effect.fn("TaskService.listTasks")(function* (
  userId: string,
  params: TaskListParams,
  filter?: TaskFilter
) {
  yield* Effect.annotateCurrentSpan("userId", userId);
  // `filter` isn't for `readRepeats`: a done day it left out would come back
  // as open.
  const [rows, { repeats, taken }] = yield* Effect.all(
    [dbSelect(userId, params, filter), readRepeats(userId)],
    { concurrency: "unbounded" }
  );
  const today = Temporal.Now.plainDateISO("UTC");
  // The two reads can straddle an edit. A full list must reserve every
  // stored day it shows, even if readRepeats missed it in this series.
  if (Object.values(params).every((param) => param == null)) {
    for (const { originalDate, recurrence, seriesMasterId } of rows) {
      if (!recurrence && seriesMasterId && originalDate) {
        taken.add(dayId(seriesMasterId, originalDate));
      }
    }
  }
  const tasks = rows
    .filter((row) => !missingWords(taskTexts(row), params.query ?? ""))
    .flatMap((row) => listedTasks(row, params, taken, today));
  const limited = params.limit == null ? tasks : tasks.slice(0, params.limit);
  return {
    repeats: {
      rules: rows
        .filter((row) => row.recurrence)
        .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate))),
      taken: [...taken],
    },
    tasks: withRecurrence(limited, repeats),
  };
});

/** Return the edited task before any subtasks it moved or completed. */
const getStoredTasks = (userId: string, taskIds: [string, ...string[]]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const tasks = yield* db.query.taskTable
      .findMany({
        orderBy: (task, { desc }) =>
          taskIds.length > 1 ? desc(eq(task.id, taskIds[0])) : undefined,
        where: {
          id: { in: taskIds },
          recurrence: { isNull: true },
          skipped: false,
          userId,
        },
        with: taskRelations,
      })
      .pipe(Effect.orDie);
    if (!tasks.some((task) => task.seriesMasterId)) {
      return tasks;
    }
    const { repeats } = yield* readRepeats(userId);
    return withRecurrence(tasks, repeats);
  });

const dbUpdate = (
  userId: string,
  taskId: string,
  input: Partial<TaskInsertRow>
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

const dbDelete = (userId: string, taskId: string, scope: DeleteScope) =>
  Effect.gen(function* () {
    const db = yield* Database;
    return yield* db
      .delete(taskTable)
      .where(
        and(
          eq(taskTable.id, taskId),
          eq(taskTable.userId, userId),
          // A retry can miss the task but still match its skipped row.
          scope === "this" ? eq(taskTable.skipped, false) : undefined
        )
      )
      .pipe(Effect.orDie);
  });

const dbInsertTaskTags = (values: TaskTagInsert[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(taskTagTable).values(values).pipe(Effect.orDie);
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
    const uniqueTagIds = [...new Set(tagIds)];
    if (uniqueTagIds.length === 0) {
      return uniqueTagIds;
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

const replaceTaskTagsForTasks = (
  taskIds: [string, ...string[]],
  tagIds: string[]
) =>
  Effect.gen(function* () {
    // Replace tag links atomically by clearing then inserting.
    yield* dbDeleteTaskTagsForTasks(taskIds);
    yield* insertTaskTagsForTasks(taskIds, tagIds);
  });

// ============================================================================
// Repeating tasks (documents/state.md, "Repeating tasks")
// ============================================================================

const toSeriesRow = ({
  blocks: _,
  tags,
  ...task
}: TaskSelect & {
  blocks?: StoredTask["blocks"];
  tags: { id: string }[];
}): SeriesRow => ({
  ...task,
  tagIds: tags.map((tag) => tag.id),
});

/** Every row of a series: its rules and its changed days, deleted ones too. */
const readSeries = Effect.fn("readSeries")(function* (
  userId: string,
  seriesMasterId: string
) {
  const db = yield* Database;
  const rows = yield* db.query.taskTable
    .findMany({
      where: { seriesMasterId, userId },
      with: { tags: { columns: { id: true } } },
    })
    .pipe(Effect.orDie);
  return rows.map(toSeriesRow);
});

const writeSeries = Effect.fn("writeSeries")(function* (
  { remove, rows }: SeriesChange,
  updatedAt: Temporal.Instant = Temporal.Now.instant()
) {
  const db = yield* Database;
  yield* db
    .transaction((tx) =>
      Effect.gen(function* () {
        yield* tx.delete(taskTable).where(inArray(taskTable.id, remove));
        if (rows.length > 0) {
          yield* tx
            .insert(taskTable)
            .values(
              rows.map(({ tagIds: _, ...row }) => ({ ...row, updatedAt }))
            );
        }
        const tags = rows.flatMap((row) =>
          buildTaskTagRows([row.id], row.tagIds)
        );
        if (tags.length > 0) {
          yield* tx.insert(taskTagTable).values(tags);
        }
      })
    )
    // A failed query, or the transaction failing to begin or commit.
    .pipe(
      Effect.catchTags({
        EffectDrizzleQueryError: Effect.die,
        SqlError: Effect.die,
      })
    );
});

/** Gives a day of a series a row of its own, unless it has one. */
const saveDay = Effect.fn("saveDay")(function* ({
  blocks: _,
  tags,
  ...task
}: StoredTask) {
  const db = yield* Database;
  const saved = yield* db
    .insert(taskTable)
    .values({ ...task, recurrence: null })
    .onConflictDoNothing()
    .returning({ id: taskTable.id })
    .pipe(Effect.orDie);
  yield* insertTaskTagsForTasks(
    saved.map((row) => row.id),
    tags.map((tag) => tag.id)
  );
});

const checkRepeat = Effect.fn("checkRepeat")(function* (
  recurrence: TaskRecurrence | undefined,
  startDate: Temporal.PlainDate | null | undefined
) {
  if (!startDate) {
    return yield* Effect.fail(
      new InvalidTaskError({ message: "A repeating task needs a start date." })
    );
  }
  if (recurrence && repeatDays(recurrence, startDate).next().done) {
    return yield* Effect.fail(
      new InvalidTaskError({ message: "This repeat ends before it starts." })
    );
  }
});

/** Edits a day of a series and every later one. Returns that day. */
const updateFollowing = Effect.fn("updateFollowing")(function* (
  task: SeriesRow & {
    originalDate: Temporal.PlainDate;
    seriesMasterId: string;
  },
  edit: Partial<SeriesRow>,
  updatedAt: Temporal.Instant
) {
  const { userId } = task;
  const { startDate } = { ...task, ...edit };
  if (edit.recurrence !== null) {
    yield* checkRepeat(edit.recurrence, startDate);
  }
  const series = yield* readSeries(userId, task.seriesMasterId);
  const change = editFollowing(series, task, edit);
  yield* writeSeries(change, updatedAt);
  // A new pattern or date can give the day a new ID, or take it away: then the
  // next one.
  const seriesIds = new Set(change.rows.map((row) => row.seriesMasterId));
  const { tasks } = yield* listTasks(userId, { startDateMin: startDate });
  const [next] = tasks
    .filter((other) => seriesIds.has(other.seriesMasterId))
    .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)));
  const edited = tasks.find(({ id }) => id === task.id) ?? next;
  return edited ? [edited] : [];
});

const getTask = Effect.fn("TaskService.getTask")(function* (
  userId: string,
  taskId: string
) {
  yield* Effect.annotateCurrentSpan("userId", userId);
  const [stored] = yield* getStoredTasks(userId, [taskId]);
  if (stored) {
    return stored;
  }
  const day = dayInId(taskId);
  const { tasks: onThatDay } = day
    ? yield* listTasks(userId, { startDateMax: day, startDateMin: day })
    : { tasks: [] };
  const task = onThatDay.find(({ id }) => id === taskId);
  if (!task) {
    return yield* Effect.fail(new TaskNotFoundError({ taskId }));
  }
  return task;
});

// Copies the schedule from the blocks as saved: another client may have
// changed them since the check. The row is locked first, so of two copies at
// once, the last one sees both changes.
const copyScheduleFromBlocks = Effect.fn("copyScheduleFromBlocks")(
  function* (userId: string, taskId: string, edit: TaskUpdate) {
    const db = yield* Database;
    yield* db
      .select({ id: taskTable.id })
      .from(taskTable)
      .where(eq(taskTable.id, taskId))
      .for("no key update")
      .pipe(Effect.orDie);
    const saved = yield* getTask(userId, taskId);
    const { blocks, ...slot } = blockSchedule(saved.blocks);
    const [updated] = yield* dbUpdate(userId, taskId, { ...edit, ...slot });
    return { ...saved, ...updated, blocks };
  },
  (copy) =>
    Database.use((db) => db.transaction(() => copy)).pipe(
      Effect.catchTag("SqlError", Effect.die)
    )
);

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
  const parent = yield* getTask(userId, parentTaskId).pipe(
    Effect.catchTag("TaskNotFoundError", () => Effect.succeed(null))
  );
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

/** Finishes a subtask, moves it inside its parent's dates, or both. */
const changeSubtask = Effect.fn("changeSubtask")(function* (
  userId: string,
  subtask: Pick<StoredTask, "dueDate" | "id" | "startDate">,
  parent: TaskDates,
  {
    complete,
    move,
    now,
  }: { complete: boolean; move: boolean; now: Temporal.Instant }
) {
  const edit: TaskUpdate = {
    updatedAt: now,
    ...(complete && { completedAt: now, status: "done" }),
  };
  if (!move) {
    yield* dbUpdate(userId, subtask.id, edit);
    return;
  }
  yield* moveOpenBlocks(subtask.id, parent);
  yield* copyScheduleFromBlocks(userId, subtask.id, {
    ...edit,
    dueDate: clampSubtaskDate(subtask.dueDate, parent),
    startDate: clampSubtaskDate(subtask.startDate, parent),
  });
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
    Pick<StoredTask, "id" | "parentTaskId" | "status" | "title">,
  repeats: boolean,
  options?: {
    completeOpenSubtasks?: boolean;
    moveSubtasksInside?: boolean;
    now: Temporal.Instant;
  }
) {
  const { dueDate, startDate } = subtaskBounds(next);
  const { completeOpenSubtasks, moveSubtasksInside } = options ?? {};
  if (
    next.parentTaskId === null &&
    !repeats &&
    !completeOpenSubtasks &&
    startDate === null &&
    dueDate === null
  ) {
    return [];
  }

  const { query } = yield* Database;
  const subtasks = yield* query.taskTable
    .findMany({
      columns: {
        dueDate: true,
        id: true,
        startDate: true,
        status: true,
        title: true,
      },
      orderBy: { createdAt: "desc", id: "asc" },
      where: { parentTaskId: next.id, skipped: false, userId },
      with: { blocks: { columns: { done: true, startDate: true } } },
    })
    .pipe(Effect.orDie);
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
  if (outside.length > 0 && !moveSubtasksInside) {
    return yield* Effect.fail(
      new InvalidTaskError({
        message: parentRangeMessage(next, outside),
      })
    );
  }
  if (!(options && (completeOpenSubtasks || moveSubtasksInside))) {
    return [];
  }
  const finish = completeOpenSubtasks === true && next.status === "done";
  const changed: string[] = [];
  for (const subtask of subtasks) {
    const move = outside.includes(subtask);
    const complete = finish && subtask.status !== "done";
    if (!(move || complete)) {
      continue;
    }
    yield* changeSubtask(userId, subtask, next, {
      complete,
      move,
      now: options.now,
    });
    changed.push(subtask.id);
  }
  return changed;
});

export class TaskService extends Context.Service<TaskService>()("TaskService", {
  make: Effect.sync(() => {
    const createTask = Effect.fn("TaskService.createTask")(function* (
      userId: string,
      input: TaskInsertInput
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      const {
        id = uuidv7(),
        parentChecklist,
        tagIds,
        ...unsafeTaskInput
      } = input;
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

      const { recurrence, ...row } = taskInput;
      if (recurrence) {
        yield* checkRepeat(recurrence, row.startDate);
      }
      const db = yield* Database;
      const made = yield* db
        .transaction(() =>
          Effect.gen(function* () {
            const rows = yield* db
              .insert(taskTable)
              .values({ ...row, id, userId })
              .onConflictDoNothing()
              .returning({ id: taskTable.id })
              .pipe(Effect.orDie);
            if (rows.length > 0 && row.parentTaskId && parentChecklist) {
              yield* dbUpdate(userId, row.parentTaskId, {
                checklist: parentChecklist,
              });
            }
            return rows;
          })
        )
        .pipe(Effect.catchTag("SqlError", Effect.die));
      // None when it's sent again, after its answer was lost.
      if (made.length > 0) {
        yield* insertTaskTagsForTasks([id], normalizedTagIds ?? []);
      }
      const created = yield* getStoredTasks(userId, [id]);
      if (!recurrence || created.some((task) => task.seriesMasterId)) {
        return created;
      }
      yield* Effect.forEach(created, (task) =>
        writeSeries(startSeries(toSeriesRow(task), recurrence))
      );
      return yield* getStoredTasks(userId, [id]);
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

      const now = Temporal.Now.instant();
      const { recurrence, tagIds, ...rest } =
        stripSystemManagedTaskFields(input);
      const dbInput = {
        ...rest,
        ...completedAtChange(task.status, rest.status, now),
      };
      // A task with blocks is scheduled by them (documents/task-blocks.md).
      if (
        task.blocks.length > 0 &&
        [recurrence, rest.durationMinutes, rest.startDate, rest.startTime].some(
          (value) => value !== undefined
        )
      ) {
        return yield* Effect.fail(
          new InvalidTaskError({
            message:
              "This task is scheduled by its blocks, so its start, length and repeat can't be set here. Move or resize a block instead (tasks.updateBlock, or update_task_block over MCP).",
          })
        );
      }
      const normalizedTagIds = yield* resolveTagIdsForUser(userId, tagIds);
      const changedSubtaskIds = yield* applySubtaskRules(
        userId,
        { ...task, ...dbInput, id: taskId },
        Boolean(task.seriesMasterId || recurrence),
        { ...subtaskOptions, now }
      );

      const seriesEdit = () => {
        const row = toSeriesRow(task);
        const edit = changedFields(row, {
          ...dbInput,
          recurrence,
          tagIds: normalizedTagIds,
        });
        return { row, edit };
      };
      const { originalDate, seriesMasterId } = task;
      if (originalDate && seriesMasterId && scope === "following") {
        const { row, edit } = seriesEdit();
        return yield* updateFollowing(
          { ...row, originalDate, seriesMasterId },
          edit,
          now
        );
      }
      if (seriesMasterId) {
        yield* saveDay(task);
      } else if (recurrence) {
        const { row, edit } = seriesEdit();
        const repeating = { ...row, ...edit };
        yield* checkRepeat(recurrence, repeating.startDate);
        yield* writeSeries(startSeries(repeating, recurrence), now);
        return yield* getStoredTasks(userId, [taskId]);
      }

      // Tags alone don't mark a day as changed on its own: tagging every day
      // of a series one by one must not keep them all when its pattern
      // changes.
      yield* dbUpdate(userId, taskId, {
        ...dbInput,
        updatedAt: now,
        ...(Object.keys(dbInput).length > 0 && { isException: true }),
      });
      if (normalizedTagIds !== undefined) {
        yield* replaceTaskTagsForTasks([taskId], normalizedTagIds);
      }
      return yield* getStoredTasks(userId, [taskId, ...changedSubtaskIds]);
    });

    const deleteTask = Effect.fn("TaskService.deleteTask")(function* (
      userId: string,
      taskId: string,
      scope: DeleteScope
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      yield* Effect.annotateCurrentSpan("taskId", taskId);
      yield* Effect.annotateCurrentSpan("scope", scope);
      const task = yield* getTask(userId, taskId).pipe(
        // Task already deleted or doesn't exist
        Effect.catchTag("TaskNotFoundError", () => Effect.succeed(null))
      );
      if (!(task?.seriesMasterId && task.originalDate)) {
        yield* dbDelete(userId, taskId, scope);
        return;
      }
      if (scope === "following") {
        const series = yield* readSeries(userId, task.seriesMasterId);
        yield* writeSeries(endSeries(series, task.originalDate));
        return;
      }
      // The row stays, without what was in it, so its rule leaves the day out.
      yield* saveDay(task);
      yield* dbUpdate(userId, taskId, {
        checklist: [],
        description: null,
        isException: true,
        links: [],
        skipped: true,
        title: "",
      });
    });

    /** Puts the parent's subtasks in the order of `subtaskIds`. */
    const reorderSubtasks = Effect.fn("TaskService.reorderSubtasks")(function* (
      userId: string,
      parentTaskId: string,
      subtaskIds: readonly string[]
    ) {
      yield* Effect.annotateCurrentSpan("userId", userId);
      yield* Effect.annotateCurrentSpan("taskId", parentTaskId);
      if (subtaskIds.length === 0) {
        return;
      }

      const db = yield* Database;
      const scope = and(
        eq(taskTable.parentTaskId, parentTaskId),
        eq(taskTable.userId, userId)
      );
      // Use each UUID's last slot in the full input. New subtasks at 0 follow.
      const requested = sql`(
        select id, max(ordinality) - 1 - ${subtaskIds.length} as position
        from unnest(${sql.param(subtaskIds)}::uuid[]) with ordinality as ids(id)
        group by id
      ) as requested`;
      // A delete locks the parent first, then cascades in any child order.
      // Lock the parent key before siblings so the cascade can't interleave.
      // Drags lock every submitted sibling in ID order, even positions that
      // look unchanged before we wait for another reorder to commit.
      const siblings = sql`(
        select id, requested.position
        from ${taskTable} join ${requested} using (id)
        where ${scope} and exists (
          select 1 from ${taskTable}
          where ${taskTable.id} = ${parentTaskId} and ${taskTable.userId} = ${userId}
          for key share
        )
        order by id
        for no key update of ${taskTable}
      ) as siblings`;
      yield* db
        .update(taskTable)
        .set({
          subtaskPosition: sql`siblings.position`,
          // Reordering isn't an edit.
          updatedAt: sql`${taskTable.updatedAt}`,
        })
        .from(siblings)
        .where(and(scope, eq(taskTable.id, sql`siblings.id`)))
        .pipe(Effect.orDie);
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
          .onConflictDoNothing()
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
