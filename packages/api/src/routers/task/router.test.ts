import { describe, expect, mock, test } from "bun:test";
import { Layer, ManagedRuntime } from "effect";
import { Temporal } from "temporal-polyfill";
import type { TaskUpdateDecoded } from "./contract";

// Run with a migrated scratch DATABASE_URL. Redis is faked.
describe.skipIf(!process.env.DATABASE_URL)("updating a task", () => {
  test("keeps the task's place, unless the update gives one or moves it to another day", async () => {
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
    const { eq } = await import("drizzle-orm");
    const { call } = await import("@orpc/server");
    const { taskSelectCodec, taskUpdateCodec } = await import("./contract");
    const { keyAt } = await import("./order");
    const { TaskService } = await import("./client");
    const { taskRouter } = await import("./router");
    const runtime = ManagedRuntime.make(
      Layer.mergeAll(DatabaseLive, TaskService.layer)
    );

    const now = new Date();
    const id = `task-update-${crypto.randomUUID()}`;
    const testUser = {
      createdAt: now,
      email: `${id}@example.com`,
      emailVerified: true,
      id,
      name: "Task update test",
      updatedAt: now,
    };
    await db.insert(user).values(testUser);
    // The handlers use only the database and the task service from this runtime.
    const context = {
      "effect/context": await runtime.context(),
      user: testUser,
    } as import("../../context").Context;

    try {
      const [created] = await call(
        taskRouter.create,
        { title: "Buy milk" },
        { context }
      );
      const before = taskSelectCodec.parse(created);
      const update = async (task: TaskUpdateDecoded) => {
        const [updated] = await call(
          taskRouter.update,
          { id: before.id, scope: "this", task: taskUpdateCodec.encode(task) },
          { context }
        );
        return taskSelectCodec.parse(updated);
      };

      // A new task has no place of its own, and a move gives it one.
      expect(before.sortKey).toBeNull();
      const placed = await update({ sortKey: "Zx4" });
      expect(placed.sortKey).toBe("Zx4");
      // A move alone is no edit: one of a series stays one of it.
      expect(placed.isException).toBe(false);

      // Another edit leaves it where it was put, done and undone included.
      expect((await update({ status: "done" })).sortKey).toBe("Zx4");
      expect((await update({ status: "todo" })).sortKey).toBe("Zx4");
      expect((await update({ title: "Buy oat milk" })).sortKey).toBe("Zx4");
      await expect(update({ sortKey: "not a key" })).rejects.toThrow();
      await expect(update({ sortKey: "Zx0" })).rejects.toThrow();

      // Given a day, it joins that day's list at the top; taken back off
      // it, the Inbox's. The same day again moves nothing.
      const startDate = Temporal.PlainDate.from("2026-12-08");
      const beforeMove = keyAt(Date.now());
      const dated = (await update({ startDate })).sortKey ?? "";
      expect(keyAt(Date.now()) <= dated && dated <= beforeMove).toBe(true);
      expect((await update({ startDate })).sortKey).toBe(dated);
      const undated = (await update({ startDate: null })).sortKey ?? "";
      expect(keyAt(Date.now()) <= undated && undated <= dated).toBe(true);
      // An update that says where the task goes is taken at its word.
      expect((await update({ sortKey: "Zx4", startDate })).sortKey).toBe("Zx4");
      expect((await update({ sortKey: null })).sortKey).toBeNull();
    } finally {
      await db.delete(user).where(eq(user.id, id));
      await runtime.dispose();
    }
  });
});
