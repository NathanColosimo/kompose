import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { Layer, ManagedRuntime } from "effect";
import { Temporal } from "temporal-polyfill";
import type z from "zod";
import type {
  CreateTaskInput,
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
  let deleteFollowing: (id: string) => Promise<unknown>;
  let list: (params: ListParams) => Promise<string[]>;
  /** Marks a task done at `completedAt`, which no client can choose. */
  let completeAt: (taskId: string, completedAt: string) => Promise<void>;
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
    deleteFollowing = (taskId) =>
      call(taskRouter.delete, { id: taskId, scope: "following" }, { context });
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

    const tagged = await update(before.id, { tagIds: [] });
    expect(tagged.updatedAt.equals(before.updatedAt)).toBe(false);
  });

  test("completedAt follows status changes, unless the update gives one", async () => {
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

    // Undo: the time the client read comes back exactly as it was stored.
    const undone = await update(task.id, { completedAt, status: "done" });
    expect(undone.completedAt?.equals(completedAt)).toBe(true);

    // Several done together: the one time they're given.
    const updatedAt = Temporal.Instant.from("2026-12-01T09:00:00Z");
    await update(task.id, { status: "todo" });
    const together = await update(task.id, { status: "done", updatedAt });
    expect(together.completedAt?.equals(updatedAt)).toBe(true);

    // From a device whose clock is ahead.
    const now = Temporal.Now.instant();
    await update(task.id, { status: "todo" });
    const ahead = await update(task.id, {
      status: "done",
      updatedAt: now.add({ hours: 1 }),
    });
    for (const time of [ahead.completedAt, ahead.updatedAt]) {
      expect(time?.since(now).total("minutes")).toBeLessThan(1);
    }
  });

  test("a task created done is stamped", async () => {
    const done = await create({ status: "done", title: "Already done" });
    expect(done.completedAt).not.toBeNull();
  });

  test("deleting an occurrence with no date and what follows it deletes only it", async () => {
    const first = await create({
      recurrence: { count: 3, freq: "DAILY", interval: 1 },
      startDate: Temporal.PlainDate.from("2026-12-21"),
      title: "Water the plants",
    });
    await update(first.id, { startDate: null, title: "Water them some day" });
    await deleteFollowing(first.id);
    expect(await list({ query: "Water" })).toEqual([
      "Water the plants",
      "Water the plants",
    ]);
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
});
