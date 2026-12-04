import { describe, expect, mock, test } from "bun:test";
import { Layer, ManagedRuntime } from "effect";
import type { TaskUpdateDecoded } from "./contract";

// Run with a migrated scratch DATABASE_URL. Redis is faked.
describe.skipIf(!process.env.DATABASE_URL)("updating a task", () => {
  test("stamps the update time, unless the update gives one", async () => {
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

      const done = await update({ status: "done" });
      expect(done.updatedAt.equals(before.updatedAt)).toBe(false);

      // Undo: the time the client read comes back exactly as it was stored.
      const undone = await update({
        status: "todo",
        updatedAt: before.updatedAt,
      });
      expect(undone.updatedAt.equals(before.updatedAt)).toBe(true);
    } finally {
      await db.delete(user).where(eq(user.id, id));
      await runtime.dispose();
    }
  });
});
