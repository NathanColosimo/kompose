import { expect, mock, test } from "bun:test";
import type { TaskRecurrence, TaskSelect } from "@kompose/db/schema/task";
import {
  taskInsertSchema,
  taskSelectSchema,
  taskUpdateSchema,
} from "@kompose/db/schema/task";
import type { SQL, Table } from "drizzle-orm";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { Context, Effect, Layer } from "effect";
import { Temporal } from "temporal-polyfill";
import type { TaskChanges, UpdateScope } from "./contract";
import { completedAtChange } from "./contract";
import { editFollowing, isDatedSeriesTask } from "./series";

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
const saveFollowing = (
  recurrence: TaskRecurrence | null | undefined,
  status: "todo" | "done" | "unchanged" = "done",
  before = [
    occurrence("first", "2026-11-10", status === "done" ? "todo" : "done"),
    occurrence("second", "2026-11-11", "todo"),
    occurrence("third", "2026-11-12", "done"),
  ],
  changes: TaskChanges = {}
) =>
  saveEdit(before, "first", {
    ...changes,
    recurrence,
    ...(status === "unchanged" ? {} : { status }),
    title: "After",
  });

/** The tasks after an edit to the one with `editedId`. */
const saveEdit = (
  before: TaskSelect[],
  editedId: string,
  changes: TaskChanges,
  // As the apps send it.
  scope: UpdateScope = before[0]?.seriesMasterId ? "following" : "this"
) =>
  withTasks(before, (service) =>
    service.updateTask("user", editedId, changes, scope, {})
  );

/** The tasks after `act`. The first one has a tag. */
async function withTasks(
  before: TaskSelect[],
  act: (
    service: Effect.Success<typeof TaskService.make>
  ) => Effect.Effect<
    unknown,
    unknown,
    Context.Service.Identifier<typeof Database>
  >
) {
  let rows = [...before];
  stored = () => rows;
  let taskTags = [{ tagId: "home", taskId: "first" }];
  const withTags = (row: TaskSelect) => ({
    ...row,
    tags: taskTags
      .filter(({ taskId }) => taskId === row.id)
      .map(({ tagId }) => ({ id: tagId })),
  });
  const isTags = (table: Table) => getTableName(table) === "task_tag";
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
            (isTags(table) ? taskTags : rows).push(...input);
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
          where: { id?: { in: string[] }; userId: string };
        }) =>
          Effect.sync(() =>
            rows
              .filter(
                (row) =>
                  where.id?.in.includes(row.id) && row.userId === where.userId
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

const lines = (rows: Awaited<ReturnType<typeof saveFollowing>>) =>
  rows
    .map(
      ({ startDate, status, tags, title }) =>
        `${startDate} ${title} ${status} ${tags.map(({ id }) => id)}`
    )
    .sort();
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

test("A new pattern keeps the selected occurrence's row, also when it was ticked on its own", async () => {
  const rows = await saveFollowing(
    { freq: "DAILY", interval: 2, count: 3 },
    "unchanged",
    ["first", "second", "third"].map((id, index) => ({
      ...occurrence(id, `2026-11-1${index}`, id === "second" ? "todo" : "done"),
      isException: id !== "second",
    }))
  );
  expect(lines(rows)).toEqual([
    "2026-11-10 After done home",
    "2026-11-12 After todo home",
    // Ticked on its own, so it stays.
    "2026-11-12 Before done ",
    "2026-11-14 After todo home",
  ]);
  expect(rows[0]?.id).toBe("first");
});

test("A new pattern that ends before it starts keeps the selected occurrence", async () => {
  const rows = await saveFollowing({
    freq: "DAILY",
    interval: 1,
    until: "2026-11-01",
  });
  expect(lines(rows)).toEqual(["2026-11-10 After done home"]);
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

test.each<{
  due: string[];
  start: string;
  what: string;
  seriesMasterId?: string;
}>([
  {
    due: ["2026-12-10", "2026-12-17"],
    start: "2026-12-07",
    what: "A single task keeps its due date",
  },
  {
    due: ["2026-12-23", "2026-12-30"],
    start: "2026-12-14",
    what: "A single task that would start after its due date keeps its nine days",
  },
  {
    due: ["2026-12-16", "2026-12-23"],
    seriesMasterId: "first",
    start: "2026-12-07",
    what: "A task of a series keeps its nine days",
  },
])(
  "$what when it gets another start and repeat",
  async ({ due, seriesMasterId = null, start }) => {
    const task = {
      ...occurrence("first", "2026-12-01", "todo"),
      dueDate: Temporal.PlainDate.from("2026-12-10"),
      recurrence: null,
      seriesMasterId,
    };
    const rows = await saveFollowing(
      { freq: "WEEKLY", byDay: ["MO"], count: 2, interval: 1 },
      "todo",
      [task],
      { startDate: Temporal.PlainDate.from(start) }
    );
    expect(rows.map((row) => row.dueDate?.toString())).toEqual(due);
  }
);

test("A single task given a pattern moves to its first day, and its days get its tags", async () => {
  // A Tuesday.
  const single = {
    ...occurrence("first", "2026-11-10", "todo"),
    dueDate: Temporal.PlainDate.from("2026-11-11"),
    recurrence: null,
    seriesMasterId: null,
  };
  const rows = await saveFollowing(
    { freq: "WEEKLY", byDay: ["WE", "FR"], count: 3, interval: 1 },
    "todo",
    [single]
  );
  expect(lines(rows)).toEqual([
    "2026-11-11 After todo home",
    "2026-11-13 After todo home",
    "2026-11-18 After todo home",
  ]);
  expect(rows.map((row) => row.dueDate?.toString())).toEqual([
    "2026-11-11",
    "2026-11-13",
    "2026-11-18",
  ]);
});

/** A Tuesday. */
const gym = {
  ...occurrence("first", "2026-11-10", "done"),
  dueDate: Temporal.PlainDate.from("2026-11-11"),
  isException: true,
};
const threeTimes = (...byDay: ("MO" | "TH" | "WE")[]): TaskRecurrence => ({
  byDay,
  count: 3,
  freq: "WEEKLY",
  interval: 1,
});
test.each<{ before: TaskSelect[]; what: string }>([
  {
    before: [gym, occurrence("second", "2026-11-12", "todo")],
    what: "of a series",
  },
  {
    before: [{ ...gym, recurrence: null, seriesMasterId: null }],
    what: "on its own",
  },
])(
  "A done task $what stays on its day when it gets a pattern of other days",
  async ({ before }) => {
    const rows = await saveFollowing(
      threeTimes("MO", "WE"),
      "unchanged",
      before
    );
    expect(lines(rows)).toEqual([
      "2026-11-10 After done home",
      "2026-11-11 After todo home",
      "2026-11-16 After todo home",
      "2026-11-18 After todo home",
    ]);
    expect(rows[0]).toMatchObject({ dueDate: gym.dueDate, id: "first" });
  }
);

/** Its day isn't one of the pattern's. */
const doneFirst = () =>
  saveEdit([gym], "first", { recurrence: threeTimes("MO", "WE") });
const later = ["2026-11-11 todo", "2026-11-16 todo", "2026-11-18 todo"];
const days = (rows: TaskSelect[]) =>
  rows.map(({ startDate, status }) => `${startDate} ${status}`).sort();

test.each<{
  after: string[];
  changes: TaskChanges;
  scope: UpdateScope;
  what: string;
}>([
  {
    after: ["2026-11-10 todo", ...later],
    changes: { status: "todo" },
    scope: "this",
    what: "stays there when it's unticked",
  },
  {
    after: ["2026-11-10 done", ...later],
    changes: { recurrence: threeTimes("MO", "WE"), title: "After" },
    scope: "following",
    what: "leaves every day where it is when all get other words",
  },
  {
    after: [
      "2026-11-10 done",
      "2026-11-12 todo",
      "2026-11-19 todo",
      "2026-11-26 todo",
    ],
    changes: { recurrence: threeTimes("TH") },
    scope: "following",
    what: "stays there when the pattern changes again",
  },
  {
    after: ["2026-11-12 todo", "2026-11-19 todo", "2026-11-26 todo"],
    changes: { recurrence: threeTimes("TH"), status: "todo" },
    scope: "following",
    what: "is the first of the days when it's unticked and the pattern changes",
  },
])(
  "A done task that leads a series $what",
  async ({ after, changes, scope }) => {
    const rows = await saveEdit(await doneFirst(), "first", changes, scope);
    expect(days(rows)).toEqual(after);
  }
);

test("Deleting only the done task that leads a series leaves the later days, which still change together", async () => {
  const left = await withTasks(await doneFirst(), (service) =>
    service.deleteTask("user", "first", "this")
  );
  expect(days(left)).toEqual(later);
  // The editors find no pattern any more, and send none.
  const changes = { recurrence: null, title: "After" };
  const rows = await saveEdit(left, String(left[0]?.id), changes, "following");
  expect(lines(rows)).toEqual(
    later.map((day) => `${day.replace(" ", " After ")} `)
  );
});

test("A cleared pattern takes a task sent back whole out of its series", async () => {
  const [first] = await saveFollowing(null, "todo", undefined, {
    isException: false,
    seriesMasterId: "first",
  });
  expect(first).toMatchObject({ recurrence: null, seriesMasterId: null });
});

const november = (day: number) => new Temporal.PlainDate(2026, 11, day);
test.each<{ changes: TaskChanges; id?: string; what: string }>([
  { changes: { description: "Notes", title: "After" }, what: "words" },
  { changes: { status: "done", title: "After" }, what: "a tick with words" },
  { changes: { startDate: november(14) }, what: "a later day" },
  {
    changes: { dueDate: november(16), startDate: november(9) },
    what: "both dates",
  },
  { changes: { dueDate: null, startTime: null }, what: "cleared fields" },
  {
    changes: { startTime: Temporal.PlainTime.from("08:15") },
    what: "an earlier time",
  },
  { changes: { recurrence: null, title: "Once" }, what: "no repeat" },
  {
    changes: { recurrence: null, status: "done" },
    id: "first",
    what: "no repeat on the first day",
  },
  {
    changes: {
      recurrence: occurrence("first", "2026-11-10", "todo").recurrence,
      title: "After",
    },
    what: "the repeat it has",
  },
])(
  "The apps show $what for this and following as the server saves it",
  async ({ changes, id = "second" }) => {
    const before = ["first", "second", "third", "fourth"].map((day, index) => ({
      ...occurrence(day, `2026-11-1${index}`, index === 3 ? "done" : "todo"),
      dueDate: november(12 + index),
      isException: index === 3,
    }));
    const task = before.find((day) => day.id === id);
    if (!(task && isDatedSeriesTask(task))) {
      throw new Error("Not a day of the series");
    }
    const edit = {
      ...changes,
      ...completedAtChange(task.status, changes.status, Temporal.Now.instant()),
    };
    const plain = (rows: TaskSelect[]) =>
      rows.map((row) =>
        JSON.stringify({ ...row, completedAt: !!row.completedAt })
      );
    const saved = await saveEdit(before, id, changes);
    expect(plain(editFollowing(before, task, edit, {}))).toEqual(
      plain(saved.map(({ tags: _tags, ...row }) => row))
    );
  }
);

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
