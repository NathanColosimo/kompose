import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { Effect, Fiber, Layer, ManagedRuntime, Schedule } from "effect";
import { uuidv7 } from "uuidv7";

test.skipIf(!process.env.DATABASE_URL)(
  "a tag color change preserves a concurrent rename",
  async () => {
    const { DatabaseLive } = await import("@kompose/db");
    const { db } = await import("@kompose/db/legacy");
    const { user } = await import("@kompose/db/schema/auth");
    const { TagService } = await import("./client");
    const runtime = ManagedRuntime.make(
      Layer.mergeAll(DatabaseLive, TagService.layer)
    );
    const userId = crypto.randomUUID();
    await db.insert(user).values({
      createdAt: new Date(),
      email: `${userId}@example.com`,
      id: userId,
      name: "Tag test",
      updatedAt: new Date(),
    });

    try {
      const id = uuidv7();
      const tags = await runtime.runPromise(TagService);
      const tag = await runtime.runPromise(
        tags.createTag(userId, { icon: "Tag", id, name: "Before", userId })
      );
      expect(tag.id).toBe(id);
      const again = tags.createTag(userId, {
        icon: "Tag",
        id,
        name: "Again",
        userId,
      });
      expect(await runtime.runPromise(Effect.flip(again))).toMatchObject({
        _tag: "TagConflictError",
      });
      const change = await db.$client.begin(async (tx) => {
        await tx`update tag set name = 'After' where id = ${tag.id}`;
        const color = runtime.runFork(
          tags.updateTag(userId, tag.id, { color: "sky" })
        );

        // Commit the rename only once the color write is waiting for it.
        await Effect.promise(
          () => tx`
            select 1 from pg_locks
            where transactionid = pg_current_xact_id()::xid and not granted
          `
        ).pipe(
          Effect.repeat({
            schedule: Schedule.spaced("5 millis"),
            until: (rows) => rows.length > 0,
          }),
          Effect.timeout("3 seconds"),
          Effect.runPromise
        );
        return color;
      });
      expect(await runtime.runPromise(Fiber.join(change))).toMatchObject({
        color: "sky",
        name: "After",
      });
    } finally {
      await db.delete(user).where(eq(user.id, userId));
      await runtime.dispose();
    }
  }
);
