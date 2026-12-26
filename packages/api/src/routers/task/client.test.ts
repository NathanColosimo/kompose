import { expect, mock, test } from "bun:test";
import type { TaskRecurrence, TaskSelect } from "@kompose/db/schema/task";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { Context, Effect, Layer } from "effect";
import { Temporal } from "temporal-polyfill";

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
  checklist: [],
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

/** Edits the first occurrence and every later one. */
async function saveFollowing(
  recurrence: TaskRecurrence | undefined,
  status: "todo" | "done" = "done"
) {
  let rows = [
    occurrence("first", "2026-11-10", status === "done" ? "todo" : "done"),
    occurrence("second", "2026-11-11", "todo"),
    occurrence("third", "2026-11-12", "done"),
  ];
  const matching = (condition: SQL) => {
    const [id, userId, date] = new PgDialect().sqlToQuery(condition).params;
    return rows.filter(
      (row) =>
        row.userId === userId &&
        (date === undefined
          ? row.id === id
          : row.seriesMasterId === id &&
            row.startDate !== null &&
            Temporal.PlainDate.compare(row.startDate, String(date)) >= 0)
    );
  };
  const db = {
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
    query: {
      taskTable: {
        findMany: ({
          where,
        }: {
          // The lookup of a task's subtasks has no `id`, and finds none.
          where: { id?: { in: string[] }; userId: string };
        }) =>
          Effect.sync(() =>
            rows
              .filter(
                (row) =>
                  where.id?.in.includes(row.id) && row.userId === where.userId
              )
              .map((row) => ({ ...row, blocks: [], tags: [] }))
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
        { recurrence, status, title: "After" },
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
  rows.map((row) => row.completedAt?.toString().slice(0, 10) ?? null);
const today = new Date().toISOString().slice(0, 10);

test("Mark done with following edits changes only the selected occurrence's status", async () => {
  const rows = await saveFollowing(undefined);
  expect(rows.map((row) => row.title)).toEqual(["After", "After", "After"]);
  expect(rows.map((row) => row.status)).toEqual(["done", "todo", "done"]);
  expect(completedAt(rows)).toEqual([today, null, "2026-11-12"]);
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
