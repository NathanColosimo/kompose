import { Database, DatabaseLive } from "@kompose/db";
import { taskTable } from "@kompose/db/schema/task";
import { and, eq, isNull } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import type {
  ClientTaskInsertDecoded,
  DeleteScope,
  TaskListParams,
  TaskSnapshot,
  TaskUpdateDecoded,
  UpdateScope,
} from "./contract";
import { completedAtChange, taskSelectSchemaWithTags } from "./contract";
import { InvalidTaskError, TaskNotFoundError } from "./errors";
import { taskById } from "./occurrences";
import { searchSnapshot } from "./search";
import {
  changeOccurrence,
  createSeries,
  databaseErrors,
  repeatStandalone,
  setTags,
} from "./series";
import { taskReference } from "./task-reference";

const snapshot = Effect.fn("TaskService.snapshot")(function* (
  userId: string,
  id?: string
) {
  const db = yield* Database;
  const ref = id ? taskReference.parse(id) : null;
  const rows = yield* db.query.taskTable
    .findMany({
      where: {
        userId,
        seriesMasterId: { isNull: true },
        ...(ref &&
          ("id" in ref
            ? { id: ref.id }
            : {
                OR: [
                  { id: ref.seriesId },
                  {
                    seriesId: ref.seriesId,
                    originalDate: { eq: ref.originalDate },
                  },
                ],
              })),
      },
      with: { tags: true },
      orderBy: { createdAt: "desc", id: "asc" },
    })
    .pipe(Effect.orDie);
  const data: TaskSnapshot = { standalone: [], series: [] };
  const bySeries = Map.groupBy(rows, (row) => row.seriesId);
  for (const row of bySeries.get(null) ?? []) {
    const task = taskSelectSchemaWithTags.parse(row);
    if (!task.recurrence) {
      data.standalone.push(task);
      continue;
    }
    const { startDate, recurrence } = task;
    if (!startDate) {
      continue;
    }
    const exceptions = (bySeries.get(row.id) ?? []).map((saved) => {
      const { originalDate } = saved;
      if (!originalDate) {
        throw new Error("Missing occurrence date");
      }
      return {
        originalDate,
        task: saved.skipped
          ? null
          : taskSelectSchemaWithTags.parse({
              ...saved,
              recurrence,
              id: taskReference.encode({ seriesId: row.id, originalDate }),
            }),
      };
    });
    data.series.push({
      template: { ...task, startDate, recurrence },
      exceptions,
    });
  }
  return data;
});

const getTask = Effect.fn("TaskService.getTask")(function* (
  userId: string,
  taskId: string
) {
  const data = yield* snapshot(userId, taskId);
  const task = taskById(data, taskId);
  if (!task) {
    return yield* new TaskNotFoundError({ taskId });
  }
  return task;
});

const listTasks = Effect.fn("TaskService.listTasks")(function* (
  userId: string,
  params: TaskListParams
) {
  return searchSnapshot(yield* snapshot(userId), params);
});

const createTask = Effect.fn("TaskService.createTask")(function* (
  userId: string,
  input: ClientTaskInsertDecoded
) {
  if (input.recurrence) {
    if (!input.startDate) {
      return yield* new InvalidTaskError({
        message: "Recurring tasks need a start date.",
      });
    }
    return (yield* createSeries(userId, {
      ...input,
      recurrence: input.recurrence,
      startDate: input.startDate,
    })).id;
  }
  const db = yield* Database;
  const id = uuidv7();
  const { tagIds, ...fields } = input;
  yield* db
    .transaction((tx) =>
      Effect.gen(function* () {
        yield* tx.insert(taskTable).values({
          ...fields,
          id,
          userId,
          ...completedAtChange("todo", input.status, Temporal.Now.instant()),
        });
        if (tagIds) {
          yield* setTags(tx, userId, [id], tagIds);
        }
      })
    )
    .pipe(Effect.catchTags(databaseErrors));
  return id;
});

function standalone(userId: string, id: string) {
  return and(
    eq(taskTable.id, id),
    eq(taskTable.userId, userId),
    isNull(taskTable.recurrence),
    isNull(taskTable.seriesId),
    isNull(taskTable.seriesMasterId)
  );
}

const updateTask = Effect.fn("TaskService.updateTask")(function* (
  userId: string,
  id: string,
  input: TaskUpdateDecoded,
  scope: UpdateScope
) {
  if ("seriesId" in taskReference.parse(id)) {
    return yield* changeOccurrence(userId, { id, scope, change: input });
  }
  const { tagIds, pattern, end, recurrence, ...fields } = input;
  if (pattern !== undefined || end !== undefined) {
    return yield* new InvalidTaskError({
      message: "Set recurrence to repeat a standalone task.",
    });
  }
  const db = yield* Database;
  return yield* db
    .transaction((tx) =>
      Effect.gen(function* () {
        const [row] = yield* tx
          .select()
          .from(taskTable)
          .where(standalone(userId, id))
          .for("update");
        if (!row) {
          return yield* new TaskNotFoundError({ taskId: id });
        }
        if (recurrence) {
          return yield* repeatStandalone(tx, row, recurrence, {
            ...fields,
            tagIds,
          });
        }
        yield* tx
          .update(taskTable)
          .set({
            ...fields,
            ...completedAtChange(
              row.status,
              fields.status,
              Temporal.Now.instant()
            ),
            updatedAt: fields.updatedAt ?? Temporal.Now.instant(),
          })
          .where(eq(taskTable.id, id));
        if (tagIds) {
          yield* setTags(tx, userId, [id], tagIds);
        }
        return id;
      })
    )
    .pipe(Effect.catchTags(databaseErrors));
});

const deleteTask = Effect.fn("TaskService.deleteTask")(function* (
  userId: string,
  id: string,
  scope: DeleteScope
) {
  if ("seriesId" in taskReference.parse(id)) {
    yield* changeOccurrence(userId, { id, scope, change: null });
    return;
  }
  const db = yield* Database;
  const [deleted] = yield* db
    .delete(taskTable)
    .where(standalone(userId, id))
    .returning({ id: taskTable.id })
    .pipe(Effect.orDie);
  if (!deleted) {
    return yield* new TaskNotFoundError({ taskId: id });
  }
});

export class TaskService extends Context.Service<TaskService>()("TaskService", {
  make: Effect.succeed({
    createTask,
    deleteTask,
    getTask,
    listTasks,
    snapshot,
    updateTask,
  }),
}) {
  static readonly layer = Layer.effect(this, this.make).pipe(
    Layer.provide(DatabaseLive)
  );
}
