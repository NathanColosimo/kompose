import { describe, expect, mock, test } from "bun:test";
import { sql } from "drizzle-orm";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { createTestUser } from "../user-fixture.test";
import type { CreateTaskInput } from "./contract";

/** The task router against a real database, as a new user. Redis is faked. */
async function newUser() {
  mock.module("@kompose/redis", () => ({
    createSubscriber: () => {
      throw new Error("Unexpected subscription");
    },
    redis: {
      eval: () => Promise.resolve([1, 60_000]),
      publish: () => Promise.resolve(1),
    },
  }));
  const { call } = await import("@orpc/server");
  const { tagRouter } = await import("../tag/router");
  const { taskRouter } = await import("./router");
  const { context } = await createTestUser();
  return {
    create: (task: CreateTaskInput) =>
      call(taskRouter.create, task, { context }),
    createTag: () =>
      call(tagRouter.create, { icon: "Home", name: "home" }, { context }),
    list: () => call(taskRouter.list, undefined, { context }),
    markDone: (id: string) =>
      call(
        taskRouter.update,
        { id, scope: "this", task: { status: "done" } },
        { context }
      ),
  };
}

// Run with a migrated scratch DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)("a create with its own ID", () => {
  test("sent again, returns the task as it is now", async () => {
    const api = await newUser();
    const milk = { id: uuidv7(), title: "Buy milk" };
    expect(await api.create(milk)).toMatchObject([milk]);
    await api.markDone(milk.id);

    expect(await api.create(milk)).toMatchObject([{ ...milk, status: "done" }]);
    expect(await api.list()).toHaveLength(1);
  });

  test("sent again, returns every occurrence of a repeating task", async () => {
    const api = await newUser();
    const water = {
      id: uuidv7(),
      recurrence: { count: 3, freq: "DAILY", interval: 1 },
      startDate: Temporal.PlainDate.from("2026-12-10"),
      title: "Water plants",
    } as const;
    const made = (await api.create(water)).map(({ id }) => id).sort();
    expect(made).toHaveLength(3);
    expect(made).toContain(water.id);

    const again = (await api.create(water)).map(({ id }) => id).sort();
    expect(again).toEqual(made);
    expect(await api.list()).toHaveLength(3);
  });

  // Sent again in between, it would return the task without its tags.
  test("is there only once its tags are", async () => {
    const api = await newUser();
    const tag = await api.createTag();
    const { db } = await import("@kompose/db/legacy");
    const { create } = await db.transaction(async (tx) => {
      await tx.execute(sql`LOCK TABLE task_tag IN SHARE MODE`);
      const untilTagWaits = async (): Promise<void> => {
        const [waiting] = await tx.execute(
          sql`SELECT FROM pg_locks WHERE NOT granted AND relation = 'task_tag'::regclass`
        );
        if (!waiting) {
          await untilTagWaits();
        }
      };
      const creating = api.create({ tagIds: [tag.id], title: "Buy milk" });
      await untilTagWaits();
      expect(await api.list()).toEqual([]);
      return { create: creating };
    });
    expect(await create).toMatchObject([{ tags: [{ id: tag.id }] }]);
  });

  test("never reads or changes another user's task", async () => {
    const [owner, other] = [await newUser(), await newUser()];
    const id = uuidv7();
    await owner.create({ id, title: "Buy milk" });

    await expect(other.create({ id, title: "Mine now" })).rejects.toThrow();
    expect(await other.list()).toEqual([]);
    expect(await owner.list()).toMatchObject([{ id, title: "Buy milk" }]);
  });
});
