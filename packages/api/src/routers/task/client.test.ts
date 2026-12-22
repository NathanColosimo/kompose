import { expect, mock, test } from "bun:test";
import type { TaskRecurrence, TaskSelect } from "@kompose/db/schema/task";
import {
  taskInsertSchema,
  taskSelectSchema,
  taskUpdateSchema,
} from "@kompose/db/schema/task";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { Context, Effect, Layer } from "effect";
import { Temporal } from "temporal-polyfill";
import type { TaskChanges } from "./contract";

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

/** What the last save left, also when it failed. */
let stored = (): TaskSelect[] => [];

/** Edits the first occurrence and every later one; "unchanged" sends no status for a done first occurrence. */
async function saveFollowing(
  recurrence: TaskRecurrence | undefined,
  status: "todo" | "done" | "unchanged" = "done",
  before = [
    occurrence("first", "2026-11-10", status === "done" ? "todo" : "done"),
    occurrence("second", "2026-11-11", "todo"),
    occurrence("third", "2026-11-12", "done"),
  ],
  changes: TaskChanges = {}
) {
  let rows = before;
  stored = () => rows;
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
            Temporal.PlainDate.compare(row.startDate, String(date)) >= 0 &&
            (isException === undefined || row.isException === isException))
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
          // The lookup of a task's subtasks has no `id`, and finds none.
          where: { id?: { in: string[] }; userId: string };
        }) =>
          Effect.sync(() =>
            rows
              .filter(
                (row) =>
                  where.id?.in.includes(row.id) && row.userId === where.userId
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
          ...changes,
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
  rows.map((row) => row.completedAt?.toString().slice(0, 10) ?? null);
const today = new Date().toISOString().slice(0, 10);

test("Mark done with following edits changes only the selected occurrence's status", async () => {
  const rows = await saveFollowing(undefined);
  expect(rows.map((row) => row.title)).toEqual(["After", "After", "After"]);
  expect(rows.map((row) => row.status)).toEqual(["done", "todo", "done"]);
  expect(completedAt(rows)).toEqual([today, null, "2026-11-12"]);
});

test("Mark done with a new pattern completes only the selected replacement", async () => {
  const rows = await saveFollowing({ freq: "DAILY", interval: 2, count: 3 });
  expect(rows.map((row) => row.startDate?.toString())).toEqual([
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

test("A new pattern that ends before it starts keeps the selected occurrence", async () => {
  const rows = await saveFollowing({
    freq: "DAILY",
    interval: 1,
    until: "2026-11-01",
  });
  expect(
    rows.map(
      ({ startDate, status, title }) => `${startDate} ${title} ${status}`
    )
  ).toEqual(["2026-11-10 After done"]);
});

test.each<{
  changes: TaskChanges;
  due: (string | null)[];
  what: string;
}>([
  { changes: {}, due: ["2026-11-18", "2026-11-20"], what: "left out" },
  {
    changes: { dueDate: Temporal.PlainDate.from("2026-11-12") },
    due: ["2026-11-18", "2026-11-20"],
    what: "sent as it was",
  },
  {
    changes: { dueDate: Temporal.PlainDate.from("2026-11-17") },
    due: ["2026-11-17", "2026-11-19"],
    what: "edited too",
  },
  { changes: { dueDate: null }, due: [null, null], what: "cleared" },
])(
  "A new pattern from a later day, with the due date $what",
  async ({ changes, due }) => {
    const rows = await saveFollowing(
      { freq: "DAILY", interval: 2, count: 2 },
      "todo",
      [
        {
          ...occurrence("first", "2026-11-10", "todo"),
          dueDate: Temporal.PlainDate.from("2026-11-12"),
        },
      ],
      { ...changes, startDate: Temporal.PlainDate.from("2026-11-16") }
    );
    expect(rows.map((row) => row.dueDate?.toString() ?? null)).toEqual(due);
  }
);

/** An agent's end date, with a time in UTC: its day depends on the time zone. */
const unreadable = {
  freq: "DAILY",
  interval: 1,
  until: "2026-12-31T23:59:59Z",
} as const;

test("A new pattern whose end date can't be read changes nothing", async () => {
  const before = [
    occurrence("first", "2026-11-10", "todo"),
    occurrence("second", "2026-11-11", "todo"),
  ];
  await expect(saveFollowing(unreadable, "todo", before)).rejects.toThrow();
  expect(stored()).toEqual(before);
});

test("An end date that can't be read is refused, but a stored one can still be listed", () => {
  expect(taskUpdateSchema.safeParse({ recurrence: unreadable }).success).toBe(
    false
  );
  expect(taskInsertSchema.shape.recurrence.safeParse(unreadable).success).toBe(
    false
  );
  expect(taskSelectSchema.shape.recurrence.safeParse(unreadable).success).toBe(
    true
  );
  // What the server could always read, the apps may send back.
  expect(
    taskUpdateSchema.safeParse({
      recurrence: { ...unreadable, until: "2026-12-31T23:59:59" },
    }).success
  ).toBe(true);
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
