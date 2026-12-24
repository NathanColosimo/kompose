import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import type { InferContractRouterInputs } from "@orpc/contract";
import { Layer, ManagedRuntime } from "effect";
import { uuidv7 } from "uuidv7";
import type { Task } from "./contract";
import { updateTaskBlockInput } from "./contract";

test("a block can last up to 24 hours", () => {
  const edit = (durationMinutes: number) =>
    updateTaskBlockInput.parse({
      block: { durationMinutes },
      blockId: uuidv7(),
      taskId: uuidv7(),
    });
  expect(() => edit(1440)).not.toThrow();
  expect(() => edit(1441)).toThrow("24 hours");
});

// Run with a migrated scratch DATABASE_URL. Redis is faked.
describe.skipIf(!process.env.DATABASE_URL)("task blocks", () => {
  mock.module("@kompose/redis", () => ({
    createSubscriber: () => {
      throw new Error("Unexpected subscription");
    },
    redis: {
      eval: () => Promise.resolve([1, 60_000]),
      publish: () => Promise.resolve(1),
    },
  }));

  type Router = typeof import("./router").taskRouter;
  type Inputs = InferContractRouterInputs<
    typeof import("./contract").taskContract
  >;
  type Context = import("../../context").Context;
  let router: Router;
  let context: Context;
  let otherContext: Context;
  let call: typeof import("@orpc/server").call;
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    const { db } = await import("@kompose/db/legacy");
    const { DatabaseLive } = await import("@kompose/db");
    const { user } = await import("@kompose/db/schema/auth");
    const { inArray } = await import("drizzle-orm");
    ({ call } = await import("@orpc/server"));
    const { TaskService } = await import("./client");
    ({ taskRouter: router } = await import("./router"));
    const runtime = ManagedRuntime.make(
      Layer.mergeAll(DatabaseLive, TaskService.layer)
    );
    const now = new Date();
    const makeUser = (name: string) => {
      const id = `task-blocks-${name}-${crypto.randomUUID()}`;
      return {
        createdAt: now,
        email: `${id}@example.com`,
        emailVerified: true,
        id,
        name,
        updatedAt: now,
      };
    };
    const users = [makeUser("owner"), makeUser("other")];
    await db.insert(user).values(users);
    const effectContext = await runtime.context();
    // The handlers use only the database and the task service from this runtime.
    [context, otherContext] = users.map(
      (testUser) =>
        ({ "effect/context": effectContext, user: testUser }) as Context
    ) as [Context, Context];
    cleanup = async () => {
      await db.delete(user).where(
        inArray(
          user.id,
          users.map((testUser) => testUser.id)
        )
      );
      await runtime.dispose();
    };
  });

  afterAll(() => cleanup());

  const create = async (task: Inputs["create"]) => {
    const [created] = await call(router.create, task, { context });
    if (!created) {
      throw new Error("No task created");
    }
    return created;
  };
  const slot = (task: Task) => [
    task.startDate?.toString(),
    task.startTime?.toString(),
    task.durationMinutes,
  ];
  const blockSlots = (task: Task) =>
    task.blocks.map((block) => [
      block.startDate.toString(),
      block.startTime.toString(),
      block.durationMinutes,
      block.done,
    ]);
  const at = (
    startDate: string,
    startTime: string,
    durationMinutes: number
  ) => ({
    durationMinutes,
    startDate,
    startTime,
  });

  const monday9 = at("2026-12-14", "09:00:00", 120);
  const tuesday9 = at("2026-12-15", "09:00:00", 120);
  const wednesday9 = at("2026-12-16", "09:00:00", 60);

  test("Add time keeps both IDs and the task follows the first open block or the last if all are done", async () => {
    const task = await create({ ...monday9, title: "Prepare slides" });
    const firstBlockId = uuidv7();
    const id = uuidv7();
    const added = await call(
      router.addBlock,
      {
        taskId: task.id,
        firstBlockId,
        block: { ...tuesday9, id },
      },
      { context }
    );
    expect(added.blocks.map((block) => block.id)).toEqual([firstBlockId, id]);
    expect(blockSlots(added)).toEqual([
      ["2026-12-14", "09:00:00", 120, false],
      ["2026-12-15", "09:00:00", 120, false],
    ]);
    expect(slot(added)).toEqual(slot(task));

    const mark = (blockId: string, done: boolean) =>
      call(
        router.updateBlock,
        { taskId: task.id, blockId, block: { done } },
        { context }
      );
    await mark(id, true);
    const allDone = await mark(firstBlockId, true);
    expect(slot(allDone)).toEqual(["2026-12-15", "09:00:00", 120]);
    expect(slot(await mark(firstBlockId, false))).toEqual(slot(task));
  });

  test("a duplicate block ID refuses the addition", async () => {
    const task = await create({ ...monday9, title: "Draft" });
    const id = uuidv7();
    const before = await call(
      router.addBlock,
      { block: { ...tuesday9, id }, taskId: task.id },
      { context }
    );
    await expect(
      call(
        router.addBlock,
        { block: { ...wednesday9, id }, taskId: task.id },
        { context }
      )
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "This block ID is already in use.",
    });
    expect(await call(router.get, { id: task.id }, { context })).toEqual(
      before
    );
  });

  test("adding time at the same minute keeps the original slot first", async () => {
    const task = await create({ ...monday9, title: "Draft" });
    const added = await call(
      router.addBlock,
      { block: { ...monday9, durationMinutes: 30 }, taskId: task.id },
      { context }
    );
    expect(added.durationMinutes).toBe(120);
    expect(added.blocks.map((block) => block.durationMinutes)).toEqual([
      120, 30,
    ]);
  });

  test("splits a task, and its row follows the next open block as blocks are confirmed and moved", async () => {
    const task = await create({ ...monday9, title: "Plan launch" });
    const split = await call(
      router.split,
      { blocks: [monday9, tuesday9, wednesday9], taskId: task.id },
      { context }
    );
    expect(slot(split)).toEqual(["2026-12-14", "09:00:00", 120]);
    const [monday, tuesday] = split.blocks;
    if (!(monday && tuesday)) {
      throw new Error("No blocks");
    }

    const confirmed = await call(
      router.updateBlock,
      { block: { done: true }, blockId: monday.id, taskId: task.id },
      { context }
    );
    expect(slot(confirmed)).toEqual(["2026-12-15", "09:00:00", 120]);

    const moved = await call(
      router.updateBlock,
      {
        block: { durationMinutes: 30, startDate: "2026-12-18" },
        blockId: tuesday.id,
        taskId: task.id,
      },
      { context }
    );
    expect(blockSlots(moved)).toEqual([
      ["2026-12-14", "09:00:00", 120, true],
      ["2026-12-16", "09:00:00", 60, false],
      ["2026-12-18", "09:00:00", 30, false],
    ]);
    expect(slot(moved)).toEqual(["2026-12-16", "09:00:00", 60]);

    await expect(
      call(
        router.updateBlock,
        { block: { done: true }, blockId: tuesday.id, taskId: task.id },
        { context: otherContext }
      )
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      call(
        router.split,
        { blocks: [monday9, tuesday9], taskId: task.id },
        { context }
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  test("a task with blocks refuses a new start from a plain update, and takes its other edits", async () => {
    const task = await create({ ...monday9, title: "Draft" });
    await call(
      router.addBlock,
      { block: tuesday9, taskId: task.id },
      { context }
    );
    const update = (fields: Inputs["update"]["task"]) =>
      call(
        router.update,
        { id: task.id, scope: "this", task: fields },
        { context }
      );

    await expect(update({ startDate: "2026-12-20" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      update({ recurrence: { freq: "DAILY", interval: 1 } })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const [renamed] = await update({ status: "done", title: "Final" });
    expect(renamed?.title).toBe("Final");
    expect(renamed && blockSlots(renamed)).toEqual([
      ["2026-12-14", "09:00:00", 120, false],
      ["2026-12-15", "09:00:00", 120, false],
    ]);
  });

  test("a block update that changes nothing is refused", async () => {
    const task = await create({ ...monday9, title: "Draft" });
    const split = await call(
      router.split,
      { blocks: [monday9, tuesday9], taskId: task.id },
      { context }
    );

    await expect(
      call(
        router.updateBlock,
        { block: {}, blockId: split.blocks[0]?.id ?? "", taskId: task.id },
        { context }
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  test("a repeating task can't have blocks", async () => {
    const task = await create({
      ...monday9,
      recurrence: { freq: "DAILY", interval: 1, until: "2026-12-16" },
      title: "Standup",
    });
    await expect(
      call(
        router.split,
        { blocks: [monday9, tuesday9], taskId: task.id },
        { context }
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      call(router.addBlock, { block: tuesday9, taskId: task.id }, { context })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  test("parallel deletes leave the task on the remaining block", async () => {
    const task = await create({ title: "Draft" });
    const { blocks } = await call(
      router.split,
      { blocks: [monday9, tuesday9, wednesday9], taskId: task.id },
      { context }
    );
    await Promise.all(
      blocks
        .slice(0, 2)
        .map(({ id }) =>
          call(
            router.deleteBlock,
            { blockId: id, taskId: task.id },
            { context }
          )
        )
    );
    const saved = await call(router.get, { id: task.id }, { context });
    expect(slot(saved)).toEqual(["2026-12-16", "09:00:00", 60]);
  });

  test("deleting a block moves the task on, and the last one leaves it where it was", async () => {
    const task = await create({ ...monday9, title: "Review" });
    const { blocks } = await call(
      router.addBlock,
      { block: tuesday9, taskId: task.id },
      { context }
    );
    const [monday, tuesday] = blocks;
    if (!(monday && tuesday)) {
      throw new Error("No blocks");
    }

    const one = await call(
      router.deleteBlock,
      { blockId: monday.id, taskId: task.id },
      { context }
    );
    expect(blockSlots(one)).toEqual([["2026-12-15", "09:00:00", 120, false]]);
    expect(slot(one)).toEqual(["2026-12-15", "09:00:00", 120]);

    const none = await call(
      router.deleteBlock,
      { blockId: tuesday.id, taskId: task.id },
      { context }
    );
    expect(none.blocks).toEqual([]);
    expect(slot(none)).toEqual(["2026-12-15", "09:00:00", 120]);
  });
});
