import { mock } from "bun:test";
import type { TaskRecurrence, TaskSelect } from "@kompose/db/schema/task";
import type { SQL, Table } from "drizzle-orm";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { Context, Effect, Layer } from "effect";
import { Temporal } from "temporal-polyfill";

/**
 * For tests: the real task service on tasks in memory. Its own tests use it,
 * and those that hold what the apps show to what it saves.
 */

class MemoryDatabase extends Context.Service<MemoryDatabase, unknown>()(
  "Database"
) {}
mock.module("@kompose/db", () => ({
  Database: MemoryDatabase,
  DatabaseLive: Layer.empty,
}));
const { Database } = await import("@kompose/db");
const { TaskService } = await import("./client");

export const occurrence = (
  id: string,
  startDate: string,
  status: TaskSelect["status"]
): TaskSelect => ({
  completedAt:
    status === "done" ? Temporal.Instant.from(`${startDate}T18:00:00Z`) : null,
  createdAt: Temporal.Instant.from("2026-11-10T00:00:00Z"),
  description: null,
  dueDate: null,
  durationMinutes: 30,
  id,
  isException: false,
  links: [],
  parentTaskId: null,
  // In the key order Postgres returns jsonb in.
  recurrence:
    id === "first"
      ? { freq: "WEEKLY", byDay: ["TU", "WE", "TH"], count: 3, interval: 1 }
      : null,
  seriesMasterId: "first",
  startDate: Temporal.PlainDate.from(startDate),
  startTime: Temporal.PlainTime.from("09:00"),
  status,
  subtaskPosition: 0,
  title: "Before",
  updatedAt: Temporal.Instant.from("2026-11-10T00:00:00Z"),
  userId: "user",
});

let rows: TaskSelect[] = [];

/** What the last save left, also when it failed. */
export const stored = () => rows;

/** A new row, with what the database fills in. */
const withDefaults = (row: Partial<TaskSelect>): TaskSelect => ({
  ...occurrence("", "2026-11-10", "todo"),
  dueDate: null,
  recurrence: null,
  seriesMasterId: null,
  startDate: null,
  startTime: null,
  // What isn't set isn't sent to the database.
  ...Object.fromEntries(
    Object.entries(row).filter(([, value]) => value !== undefined)
  ),
});

/** The tasks after `act`. The first one has a tag. */
export async function withTasks(
  before: TaskSelect[],
  act: (
    service: Effect.Success<typeof TaskService.make>
  ) => Effect.Effect<
    unknown,
    unknown,
    Context.Service.Identifier<typeof Database>
  >
) {
  rows = [...before];
  let taskTags = [{ tagId: "home", taskId: "first" }];
  const withTags = (row: TaskSelect) => ({
    ...row,
    tags: taskTags
      .filter(({ taskId }) => taskId === row.id)
      .map(({ tagId }) => ({ id: tagId })),
  });
  const isTags = (table: Table) => getTableName(table) === "task_tag";
  const matching = (condition: SQL) => {
    const query = new PgDialect().sqlToQuery(condition);
    const [id, userId, date, isException] = query.params;
    if (query.sql.includes(" between ")) {
      const [lowest, highest, series] = query.params.map(String);
      return rows.filter(
        (row) =>
          row.id >= String(lowest) &&
          row.id <= String(highest) &&
          (series === undefined || row.seriesMasterId === series)
      );
    }
    return rows.filter(
      (row) =>
        row.userId === userId &&
        (date === undefined
          ? row.id === id
          : row.seriesMasterId === id &&
            row.startDate !== null &&
            Temporal.PlainDate.compare(row.startDate, String(date)) >= 0 &&
            (isException === undefined || row.isException === isException))
    );
  };
  const db = {
    select: () => ({
      from: (table: Table) => ({
        where: (condition: SQL) => {
          const selected = Effect.sync(() =>
            getTableName(table) === "tag"
              ? new PgDialect()
                  .sqlToQuery(condition)
                  .params.slice(1)
                  .map((id) => ({ id }))
              : matching(condition)
          );
          const same = () => selected;
          return Object.assign(selected, {
            for: same,
            limit: same,
            orderBy: same,
          });
        },
      }),
    }),
    update: () => ({
      set: (input: Partial<TaskSelect>) => ({
        where: (condition: SQL) => ({
          returning: () =>
            Effect.sync(() => {
              const ids = new Set(matching(condition).map((row) => row.id));
              rows = rows.map((row) =>
                ids.has(row.id) ? { ...row, ...input } : row
              );
              return rows.filter((row) => ids.has(row.id));
            }),
        }),
      }),
    }),
    delete: (table: Table) => ({
      where: (condition: SQL) =>
        Effect.sync(() => {
          if (isTags(table)) {
            const { params } = new PgDialect().sqlToQuery(condition);
            taskTags = taskTags.filter(
              ({ taskId }) => !params.includes(taskId)
            );
            return;
          }
          const ids = new Set(matching(condition).map((row) => row.id));
          rows = rows.filter((row) => !ids.has(row.id));
        }),
    }),
    insert: (table: Table) => ({
      values: (input: never[]) => ({
        returning: () =>
          Effect.sync(() => {
            if (isTags(table)) {
              taskTags.push(...input);
            } else {
              rows = rows.concat(input.map(withDefaults));
            }
            return input;
          }),
      }),
    }),
    transaction: (save: () => Effect.Effect<unknown>) => {
      const kept = [...rows];
      return Effect.onError(save(), () =>
        Effect.sync(() => {
          rows = kept;
        })
      );
    },
    query: {
      taskTable: {
        findMany: ({
          where,
        }: {
          // The lookup of a task's subtasks has no `id`, and finds none.
          where: {
            id?: { in: string[] };
            OR: unknown;
            userId: string;
          };
        }) =>
          Effect.sync(() =>
            rows
              .filter(
                (row) =>
                  row.userId === where.userId &&
                  (where.id?.in.includes(row.id) ||
                    (Array.isArray(where.OR) &&
                      [row.id, row.seriesMasterId].includes(where.OR[0].id)))
              )
              .map(withTags)
          ),
      },
    },
  };
  await Effect.runPromise(
    Effect.gen(function* () {
      const service = yield* TaskService.make;
      yield* act(service);
    }).pipe(
      // The fake implements only the Drizzle operations used by these service paths.
      Effect.provideService(
        Database,
        db as unknown as Context.Service.Shape<typeof Database>
      )
    )
  );
  return rows.map(withTags);
}

export const november = (day: number) => new Temporal.PlainDate(2026, 11, day);
/** Four days, the last ticked on its own. */
export const series = ["first", "second", "third", "fourth"].map(
  (id, index) => ({
    ...occurrence(id, `2026-11-1${index}`, index === 3 ? "done" : "todo"),
    dueDate: november(12 + index),
    isException: index === 3,
  })
);
/** A Tuesday. */
export const single = {
  ...occurrence("first", "2026-11-10", "todo"),
  dueDate: november(11),
  recurrence: null,
  seriesMasterId: null,
};
export const twiceAWeek: TaskRecurrence = {
  byDay: ["WE", "FR"],
  count: 3,
  freq: "WEEKLY",
  interval: 1,
};
