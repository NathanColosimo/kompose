import { expect, mock, test } from "bun:test";
import type { TaskRecurrence, TaskSelect } from "@kompose/db/schema/task";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { Context, Effect, Layer } from "effect";

// Exercise the real service against an in-memory database boundary.
class MemoryDatabase extends Context.Service<MemoryDatabase, unknown>()(
  "Database"
) {}
mock.module("@kompose/db", () => ({
  Database: MemoryDatabase,
  DatabaseLive: Layer.empty,
}));
const { Database } = await import("@kompose/db");
const { TaskService } = await import("./client");

const occurrence = (
  id: string,
  startDate: string,
  status: TaskSelect["status"]
): TaskSelect => ({
  completedAt: status === "done" ? `${startDate}T18:00:00Z` : null,
  createdAt: "2026-11-10T00:00:00Z",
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
  startDate,
  startTime: "09:00:00",
  status,
  subtaskPosition: 0,
  title: "Before",
  updatedAt: "2026-11-10T00:00:00Z",
  userId: "user",
});

/** Edits the first occurrence and every later one; "unchanged" sends no status for a done first occurrence. */
async function saveFollowing(
  recurrence: TaskRecurrence | undefined,
  status: "todo" | "done" | "unchanged" = "done"
) {
  let rows = [
    occurrence("first", "2026-11-10", status === "done" ? "todo" : "done"),
    occurrence("second", "2026-11-11", "todo"),
    occurrence("third", "2026-11-12", "done"),
  ];
  const matching = (condition: SQL) => {
    const [id, userId, date, isException] = new PgDialect().sqlToQuery(
      condition
    ).params;
    return rows.filter(
      (row) =>
        row.userId === userId &&
        (date === undefined
          ? row.id === id
          : row.seriesMasterId === id &&
            row.startDate !== null &&
            row.startDate >= String(date) &&
            (isException === undefined || row.isException === isException))
    );
  };
  const db = {
    // Queries inside join the transaction through the SQL client, not `tx`.
    transaction: <A>(run: () => A) => run(),
    execute: () => Effect.succeed([]),
    select: () => ({
      from: () => ({
        where: (condition: SQL) => {
          const selected = Effect.sync(() => matching(condition));
          return Object.assign(selected, { orderBy: () => selected });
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
    delete: () => ({
      where: (condition: SQL) =>
        Effect.sync(() => {
          const ids = new Set(matching(condition).map((row) => row.id));
          rows = rows.filter((row) => !ids.has(row.id));
        }),
    }),
    insert: () => ({
      values: (input: TaskSelect[]) => ({
        returning: () =>
          Effect.sync(() => {
            rows.push(...input);
            return input;
          }),
      }),
    }),
    query: {
      taskTable: {
        findMany: ({
          where,
        }: {
          where:
            | { id: { in: string[] }; userId: string }
            | { parentTaskId: { in: string[] }; userId: string };
        }) =>
          Effect.sync(() =>
            rows
              .filter(
                (row) =>
                  ("id" in where
                    ? where.id.in.includes(row.id)
                    : row.parentTaskId !== null &&
                      where.parentTaskId.in.includes(row.parentTaskId)) &&
                  row.userId === where.userId
              )
              .map((row) => ({ ...row, tags: [] }))
          ),
      },
    },
  };
  await Effect.runPromise(
    Effect.gen(function* () {
      const service = yield* TaskService.make;
      yield* service.updateTask(
        "user",
        "first",
        {
          recurrence,
          ...(status === "unchanged" ? {} : { status }),
          title: "After",
        },
        "following",
        {}
      );
    }).pipe(
      // The fake implements only the Drizzle operations used by these service paths.
      Effect.provideService(
        Database,
        db as unknown as Context.Service.Shape<typeof Database>
      )
    )
  );
  return rows;
}

const completedAt = (rows: TaskSelect[]) =>
  rows.map((row) => row.completedAt?.slice(0, 10) ?? null);
const today = new Date().toISOString().slice(0, 10);

test("Mark done with following edits changes only the selected occurrence's status", async () => {
  const rows = await saveFollowing(undefined);
  expect(rows.map((row) => row.title)).toEqual(["After", "After", "After"]);
  expect(rows.map((row) => row.status)).toEqual(["done", "todo", "done"]);
  expect(completedAt(rows)).toEqual([today, null, "2026-11-12"]);
});

test("Mark done with a new pattern completes only the selected replacement", async () => {
  const rows = await saveFollowing({ freq: "DAILY", interval: 2, count: 3 });
  expect(rows.map((row) => row.startDate)).toEqual([
    "2026-11-10",
    "2026-11-12",
    "2026-11-14",
  ]);
  expect(rows.map((row) => row.status)).toEqual(["done", "todo", "todo"]);
  expect(completedAt(rows)).toEqual([today, null, null]);
});

test("A new pattern keeps when the selected occurrence was done", async () => {
  const rows = await saveFollowing(
    { freq: "DAILY", interval: 2, count: 3 },
    "unchanged"
  );
  expect(rows.map((row) => row.status)).toEqual(["done", "todo", "todo"]);
  expect(completedAt(rows)).toEqual(["2026-11-10", null, null]);
});

test("Mark todo with following edits leaves future completed occurrences done", async () => {
  const rows = await saveFollowing(undefined, "todo");
  expect(rows.map((row) => row.status)).toEqual(["todo", "todo", "done"]);
  expect(completedAt(rows)).toEqual([null, null, "2026-11-12"]);
});

test("Following edits that send the series' unchanged pattern keep its occurrences", async () => {
  // Wednesday toggled off and on again in the editor.
  const rows = await saveFollowing({
    byDay: ["TU", "TH", "WE"],
    freq: "WEEKLY",
    interval: 1,
    count: 3,
  });
  expect(rows.map((row) => row.id)).toEqual(["first", "second", "third"]);
  expect(rows.map((row) => row.title)).toEqual(["After", "After", "After"]);
});
