import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from "bun:test";
import { Layer, ManagedRuntime } from "effect";
import { Temporal } from "temporal-polyfill";
import type z from "zod";
import type {
  CreateTaskInput,
  DeleteScope,
  listTasksParamsSchema,
  Task,
  TaskChanges,
} from "./contract";

/** As a caller sends them: an agent gives a date or time as text. */
type ListParams = z.input<typeof listTasksParamsSchema>;

// Run with a migrated scratch DATABASE_URL. Redis is faked.
describe.skipIf(!process.env.DATABASE_URL)("task router", () => {
  let create: (task: CreateTaskInput) => Promise<Task>;
  let update: (id: string, task: TaskChanges) => Promise<Task>;
  let list: (params: ListParams) => Promise<string[]>;
  /** Marks a task done at `completedAt`, which no client can choose. */
  let completeAt: (taskId: string, completedAt: string) => Promise<void>;
  let updateFollowing: (id: string, task: TaskChanges) => Promise<Task[]>;
  let remove: (id: string, scope: DeleteScope) => Promise<unknown>;
  /** As "Only this occurrence" once left a series' first day. */
  let loseRepeat: (id: string) => Promise<unknown>;
  /** As deleting a series' first day once did: its repeat went with it. */
  let loseFirst: (id: string) => Promise<unknown>;
  let search: (query: string) => Promise<Task[]>;
  let cleanUp: () => Promise<void>;

  beforeAll(async () => {
    mock.module("@kompose/redis", () => ({
      createSubscriber: () => {
        throw new Error("Unexpected subscription");
      },
      redis: {
        eval: () => Promise.resolve([1, 60_000]),
        publish: () => Promise.resolve(1),
      },
    }));
    const { db } = await import("@kompose/db/legacy");
    const { DatabaseLive } = await import("@kompose/db");
    const { user } = await import("@kompose/db/schema/auth");
    const { taskTable } = await import("@kompose/db/schema/task");
    const { eq } = await import("drizzle-orm");
    const { call } = await import("@orpc/server");
    const { TaskService } = await import("./client");
    const { taskRouter } = await import("./router");
    const runtime = ManagedRuntime.make(
      Layer.mergeAll(DatabaseLive, TaskService.layer)
    );

    const now = new Date();
    const id = `task-router-${crypto.randomUUID()}`;
    const testUser = {
      createdAt: now,
      email: `${id}@example.com`,
      emailVerified: true,
      id,
      name: "Task router test",
      updatedAt: now,
    };
    await db.insert(user).values(testUser);
    // The handlers use only the database and the task service from this runtime.
    const context = {
      "effect/context": await runtime.context(),
      user: testUser,
    } as import("../../context").Context;

    create = async (task) => {
      const [created] = await call(taskRouter.create, task, { context });
      if (!created) {
        throw new Error("Creating a task should return it");
      }
      return created;
    };
    update = async (taskId, task) => {
      const [updated] = await call(
        taskRouter.update,
        { id: taskId, scope: "this", task },
        { context }
      );
      if (!updated) {
        throw new Error("Updating a task should return it");
      }
      return updated;
    };
    list = async (params) =>
      (await call(taskRouter.list, { params }, { context })).map(
        (task) => task.title
      );
    completeAt = async (taskId, completedAt) => {
      await db
        .update(taskTable)
        .set({
          completedAt: Temporal.Instant.from(completedAt),
          status: "done",
        })
        .where(eq(taskTable.id, taskId));
    };
    updateFollowing = (taskId, task) =>
      call(
        taskRouter.update,
        { id: taskId, scope: "following", task },
        { context }
      );
    loseRepeat = (taskId) =>
      db
        .update(taskTable)
        .set({ recurrence: null })
        .where(eq(taskTable.id, taskId));
    loseFirst = (taskId) =>
      db.delete(taskTable).where(eq(taskTable.id, taskId));
    remove = (taskId, scope) =>
      call(taskRouter.delete, { id: taskId, scope }, { context });
    search = (query) =>
      call(taskRouter.list, { params: { query } }, { context });
    cleanUp = async () => {
      await db.delete(user).where(eq(user.id, id));
      await runtime.dispose();
    };
  });

  afterAll(() => cleanUp());

  test("stamps the update time, unless the update gives one", async () => {
    const before = await create({ title: "Buy milk" });
    const done = await update(before.id, { status: "done" });
    expect(done.updatedAt.equals(before.updatedAt)).toBe(false);

    // Undo: the time the client read comes back exactly as it was stored.
    const undone = await update(before.id, {
      status: "todo",
      updatedAt: before.updatedAt,
    });
    expect(undone.updatedAt.equals(before.updatedAt)).toBe(true);
  });

  test("completedAt follows status changes and nothing else", async () => {
    const task = await create({ title: "File taxes" });
    expect(task.completedAt).toBeNull();

    const done = await update(task.id, { status: "done" });
    const { completedAt } = done;
    if (!completedAt) {
      throw new Error("Marking done should record when");
    }

    // Edits that keep the status, even ones resending it, don't move it.
    const renamed = await update(task.id, {
      status: "done",
      title: "File the taxes",
    });
    expect(renamed.completedAt?.equals(completedAt)).toBe(true);

    const reopened = await update(task.id, { status: "todo" });
    expect(reopened.completedAt).toBeNull();
  });

  test("a task created done is stamped", async () => {
    const done = await create({ status: "done", title: "Already done" });
    expect(done.completedAt).not.toBeNull();
  });

  test("completedAtMin and completedAtMax bound completion inclusively, at any offset", async () => {
    const at = async (title: string, completedAt: string) => {
      const task = await create({ title });
      await completeAt(task.id, completedAt);
    };
    // 23:59 on Dec 6 and 00:00 on Dec 7 in New York.
    await at("filter: Dec 6", "2026-12-07T04:59:00Z");
    await at("filter: Dec 7", "2026-12-07T05:00:00Z");
    await at("filter: Dec 8", "2026-12-08T17:00:00Z");
    const titles = async (params: ListParams) =>
      (await list({ ...params, query: "filter:" })).sort();

    expect(
      await titles({
        completedAtMax: "2026-12-07T00:00:00-05:00",
        completedAtMin: "2026-12-07T00:00:00-05:00",
      })
    ).toEqual(["filter: Dec 7"]);
    expect(await titles({ completedAtMin: "2026-12-07T05:00:00Z" })).toEqual([
      "filter: Dec 7",
      "filter: Dec 8",
    ]);
  });

  describe("a series of five days", () => {
    let title: string;
    /** The days that are left of it, in order. */
    const days = async () =>
      (await search(title)).sort((a, b) =>
        String(a.startDate).localeCompare(String(b.startDate))
      );
    const dates = (tasks: Task[]) =>
      tasks.map((task) => String(task.startDate));
    const on = (date: string, tasks: Task[]) => {
      const task = tasks.find((day) => String(day.startDate) === date);
      if (!task) {
        throw new Error(`Nothing on ${date}`);
      }
      return task;
    };

    beforeEach(async () => {
      title = `Water the plants ${crypto.randomUUID()}`;
      await create({
        description: "- [ ] Ferns",
        dueDate: Temporal.PlainDate.from("2026-12-01"),
        recurrence: { count: 5, freq: "DAILY", interval: 1 },
        startDate: Temporal.PlainDate.from("2026-12-01"),
        startTime: Temporal.PlainTime.from("09:00"),
        title,
      });
    });

    test.each([
      { day: "2026-12-01", earlier: [] },
      { day: "2026-12-03", earlier: ["2026-12-01", "2026-12-02"] },
    ])(
      "keeps $day as a single task when its repeat is cleared",
      async ({ day, earlier }) => {
        const before = await days();
        // Edited on its own, so it outlives the series.
        await update(on("2026-12-04", before).id, { durationMinutes: 45 });

        await updateFollowing(on(day, before).id, {
          description: "- [x] Ferns",
          dueDate: null,
          recurrence: null,
          startTime: null,
          status: "done",
          title: `${title}, once`,
        });

        const after = await days();
        expect(dates(after)).toEqual([...earlier, day, "2026-12-04"]);
        expect(on(day, after)).toMatchObject({
          description: "- [x] Ferns",
          dueDate: null,
          id: on(day, before).id,
          recurrence: null,
          seriesMasterId: null,
          startTime: null,
          status: "done",
          title: `${title}, once`,
        });
        expect(after.slice(0, earlier.length)).toEqual(
          before.slice(0, earlier.length)
        );
      }
    );

    // The apps read the repeat from the first day. Without it they show none,
    // and send that back with every other edit.
    test("keeps every day when one is edited after the first lost the repeat", async () => {
      const before = await days();
      await loseRepeat(on("2026-12-01", before).id);
      await updateFollowing(on("2026-12-03", before).id, {
        durationMinutes: 45,
        recurrence: null,
      });
      expect((await days()).map((task) => task.durationMinutes)).toEqual([
        30, 30, 45, 45, 45,
      ]);
    });

    test("keeps every day when one is edited after the first took the repeat with it", async () => {
      const before = await days();
      await loseFirst(on("2026-12-01", before).id);
      await updateFollowing(on("2026-12-03", before).id, {
        durationMinutes: 45,
        recurrence: null,
      });
      expect((await days()).map((task) => task.durationMinutes)).toEqual([
        30, 45, 45, 45,
      ]);
    });

    test("gives its repeat to the other days when the first is deleted", async () => {
      const [first, ...others] = await days();
      if (!first) {
        throw new Error("The series has no first day");
      }
      const { recurrence } = first;
      await remove(first.id, "this");
      expect(await days()).toEqual(
        others.map((task) => ({ ...task, recurrence }))
      );

      // The apps send the repeat back with every other edit.
      await updateFollowing(on("2026-12-03", others).id, {
        durationMinutes: 45,
        recurrence,
      });
      expect((await days()).map((task) => task.durationMinutes)).toEqual([
        30, 45, 45, 45,
      ]);
    });

    test("gives its repeat to an earlier day when the first was moved past it", async () => {
      const before = await days();
      const first = on("2026-12-01", before);
      await update(first.id, {
        startDate: Temporal.PlainDate.from("2026-12-04"),
      });
      await remove(on("2026-12-03", before).id, "following");
      expect(await days()).toMatchObject([
        { recurrence: first.recurrence, startDate: before[1]?.startDate },
      ]);
    });

    test("keeps what else was edited when its repeat changes", async () => {
      await updateFollowing(on("2026-12-03", await days()).id, {
        description: null,
        dueDate: null,
        recurrence: { count: 2, freq: "DAILY", interval: 2 },
        startDate: Temporal.PlainDate.from("2026-12-04"),
        startTime: null,
      });

      const after = await days();
      expect(dates(after)).toEqual([
        "2026-12-01",
        "2026-12-02",
        "2026-12-04",
        "2026-12-06",
      ]);
      for (const task of after.slice(2)) {
        expect(task).toMatchObject({
          description: null,
          dueDate: null,
          startTime: null,
        });
      }
    });
  });
});
