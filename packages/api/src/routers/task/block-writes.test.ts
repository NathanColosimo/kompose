import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import type { InferContractRouterInputs } from "@orpc/contract";
import { Layer, ManagedRuntime } from "effect";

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
  const get = (id: string) => call(router.get, { id }, { context });
  const slot = (task: {
    durationMinutes: number;
    startDate: string | null;
    startTime: string | null;
  }) => [task.startDate, task.startTime, task.durationMinutes];
  const blockSlots = (task: Awaited<ReturnType<typeof get>>) =>
    task.blocks.map((block) => [
      block.startDate,
      block.startTime,
      block.durationMinutes,
      block.workedMinutes,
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

  test("adds time later, keeping the worked block", async () => {
    const task = await create({
      durationMinutes: 120,
      startDate: "2026-12-13",
      startTime: "09:00:00",
      title: "Write report",
    });
    expect(task.blocks).toEqual([]);

    const added = await call(
      router.addBlock,
      {
        block: at("2026-12-14", "09:00", 120),
        confirmBlock: { blockId: null, workedMinutes: 120 },
        taskId: task.id,
      },
      { context }
    );
    expect(blockSlots(added)).toEqual([
      ["2026-12-13", "09:00:00", 120, 120],
      ["2026-12-14", "09:00:00", 120, null],
    ]);
    expect(slot(added)).toEqual(["2026-12-14", "09:00:00", 120]);

    const listed = await call(router.list, undefined, { context });
    expect(listed.find((row) => row.id === task.id)?.blocks).toEqual(
      added.blocks
    );

    // A retried request finds tomorrow's block open and changes nothing.
    await expect(
      call(
        router.addBlock,
        {
          block: at("2026-12-14", "09:00", 120),
          confirmBlock: { blockId: null, workedMinutes: 120 },
          taskId: task.id,
        },
        { context }
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect((await get(task.id)).blocks).toEqual(added.blocks);

    // Once split, add time later names the block worked in.
    const tomorrow = added.blocks[1];
    if (!tomorrow) {
      throw new Error("No open block");
    }
    const addAgain = {
      block: at("2026-12-15", "09:00", 60),
      confirmBlock: { blockId: tomorrow.id, workedMinutes: 90 },
      taskId: task.id,
    };
    const again = await call(router.addBlock, addAgain, { context });
    expect(blockSlots(again)).toEqual([
      ["2026-12-13", "09:00:00", 120, 120],
      ["2026-12-14", "09:00:00", 120, 90],
      ["2026-12-15", "09:00:00", 60, null],
    ]);
    await expect(
      call(router.addBlock, addAgain, { context })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  test("splits a task upfront", async () => {
    const task = await create({
      durationMinutes: 240,
      startDate: "2026-12-13",
      startTime: "09:00:00",
      title: "Deep work",
    });
    const split = await call(
      router.split,
      {
        blocks: [
          at("2026-12-15", "13:00", 120),
          at("2026-12-15", "09:00", 120),
        ],
        taskId: task.id,
      },
      { context }
    );
    expect(blockSlots(split)).toEqual([
      ["2026-12-15", "09:00:00", 120, null],
      ["2026-12-15", "13:00:00", 120, null],
    ]);
    expect(slot(split)).toEqual(["2026-12-15", "09:00:00", 120]);

    await expect(
      call(
        router.split,
        {
          blocks: [
            at("2026-12-16", "09:00", 60),
            at("2026-12-16", "13:00", 60),
          ],
          taskId: task.id,
        },
        { context }
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  test("a date search finds a split task by any of its blocks", async () => {
    const task = await create({
      startDate: "2026-12-21",
      startTime: "09:00:00",
      title: "Find me by Wednesday",
    });
    await call(
      router.split,
      {
        blocks: [at("2026-12-21", "09:00", 60), at("2026-12-23", "09:00", 60)],
        taskId: task.id,
      },
      { context }
    );
    const found = (day: string) =>
      call(
        router.list,
        { params: { startDateMax: day, startDateMin: day } },
        { context }
      ).then((tasks) => tasks.some((each) => each.id === task.id));
    expect(await found("2026-12-23")).toBe(true);
    expect(await found("2026-12-22")).toBe(false);
  });

  test("a plain update moves only the open block", async () => {
    const task = await create({
      durationMinutes: 60,
      startDate: "2026-12-13",
      startTime: "09:00:00",
      title: "Dragged",
    });
    await call(
      router.addBlock,
      {
        block: at("2026-12-14", "09:00", 60),
        confirmBlock: { blockId: null, workedMinutes: 45 },
        taskId: task.id,
      },
      { context }
    );
    const update = (fields: Inputs["update"]["task"]) =>
      call(
        router.update,
        { id: task.id, scope: "this", task: fields },
        { context }
      );

    // An editor sends the unchanged slot with a new title.
    const [renamed] = await update({
      durationMinutes: 60,
      startDate: "2026-12-14",
      startTime: "09:00",
      title: "Renamed",
    });
    expect(renamed?.title).toBe("Renamed");
    expect(renamed?.blocks).toHaveLength(2);

    const [moved] = await update({
      startDate: "2026-12-15",
      startTime: "14:00:00",
    });
    if (!moved) {
      throw new Error("No task updated");
    }
    expect(blockSlots(moved)).toEqual([
      ["2026-12-13", "09:00:00", 60, 45],
      ["2026-12-15", "14:00:00", 60, null],
    ]);
    expect(slot(moved)).toEqual(["2026-12-15", "14:00:00", 60]);

    await expect(update({ startTime: null })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(update({ startTime: "9:00" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      update({ recurrence: { freq: "DAILY", interval: 1 } })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Once every block is confirmed, there's no open block to move.
    const open = moved.blocks[1];
    if (!open) {
      throw new Error("No open block");
    }
    await call(
      router.updateBlock,
      { block: { workedMinutes: 60 }, blockId: open.id },
      { context }
    );
    await expect(update({ startTime: "16:00:00" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(blockSlots(await get(task.id))).toEqual([
      ["2026-12-13", "09:00:00", 60, 45],
      ["2026-12-15", "14:00:00", 60, 60],
    ]);
  });

  test("a task that isn't split updates as before", async () => {
    const task = await create({
      durationMinutes: 30,
      startDate: "2026-12-13",
      startTime: "09:00:00",
      title: "Plain",
    });
    const [moved] = await call(
      router.update,
      { id: task.id, scope: "this", task: { startTime: null } },
      { context }
    );
    expect(slot(moved ?? task)).toEqual(["2026-12-13", null, 30]);
    expect(moved?.blocks).toEqual([]);
  });

  test("refuses to split a repeating task", async () => {
    const [occurrence] = await call(
      router.create,
      {
        recurrence: { count: 2, freq: "DAILY", interval: 1 },
        startDate: "2026-12-13",
        startTime: "09:00:00",
        title: "Daily",
      },
      { context }
    );
    if (!occurrence) {
      throw new Error("No series created");
    }
    await expect(
      call(
        router.split,
        {
          blocks: [
            at("2026-12-13", "09:00", 30),
            at("2026-12-13", "13:00", 30),
          ],
          taskId: occurrence.id,
        },
        { context }
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      call(
        router.addBlock,
        { block: at("2026-12-14", "09:00", 30), taskId: occurrence.id },
        { context }
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  test("deleting blocks folds the task back, then unschedules it", async () => {
    const task = await create({ title: "Split then trimmed" });
    const split = await call(
      router.split,
      {
        blocks: [at("2026-12-13", "09:00", 60), at("2026-12-14", "10:00", 90)],
        taskId: task.id,
      },
      { context }
    );
    const [first, second] = split.blocks;
    if (!(first && second)) {
      throw new Error("Not split");
    }

    // A lone unconfirmed block becomes the task's own slot.
    const folded = await call(
      router.deleteBlock,
      { blockId: first.id },
      { context }
    );
    expect(folded.blocks).toEqual([]);
    expect(slot(folded)).toEqual(["2026-12-14", "10:00:00", 90]);
    await expect(
      call(router.deleteBlock, { blockId: second.id }, { context })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // A lone confirmed block stays, so the work stays visible.
    const worked = await call(
      router.addBlock,
      {
        block: at("2026-12-15", "09:00", 30),
        confirmBlock: { blockId: null, workedMinutes: 80 },
        taskId: task.id,
      },
      { context }
    );
    const [done, planned] = worked.blocks;
    if (!(done && planned)) {
      throw new Error("No blocks");
    }
    const kept = await call(
      router.deleteBlock,
      { blockId: planned.id },
      { context }
    );
    expect(blockSlots(kept)).toEqual([["2026-12-14", "10:00:00", 90, 80]]);
    expect(slot(kept)).toEqual(["2026-12-14", "10:00:00", 90]);

    const unscheduled = await call(
      router.deleteBlock,
      { blockId: done.id },
      { context }
    );
    expect(unscheduled.blocks).toEqual([]);
    expect(slot(unscheduled)).toEqual([null, null, 90]);
  });

  test("updates a block's slot and worked time", async () => {
    const task = await create({
      durationMinutes: 60,
      startDate: "2026-12-13",
      startTime: "09:00:00",
      title: "Corrected",
    });
    const added = await call(
      router.addBlock,
      { block: at("2026-12-14", "09:00", 60), taskId: task.id },
      { context }
    );
    const [first, second] = added.blocks;
    if (!(first && second)) {
      throw new Error("No blocks");
    }
    expect(slot(added)).toEqual(["2026-12-13", "09:00:00", 60]);

    const confirmed = await call(
      router.updateBlock,
      { block: { workedMinutes: 0 }, blockId: first.id },
      { context }
    );
    expect(slot(confirmed)).toEqual(["2026-12-14", "09:00:00", 60]);

    const moved = await call(
      router.updateBlock,
      {
        block: { durationMinutes: 45, startTime: "11:00" },
        blockId: second.id,
      },
      { context }
    );
    expect(blockSlots(moved)).toEqual([
      ["2026-12-13", "09:00:00", 60, 0],
      ["2026-12-14", "11:00:00", 45, null],
    ]);
    expect(slot(moved)).toEqual(["2026-12-14", "11:00:00", 45]);

    // Clearing the confirmation reopens the earlier block.
    const reopened = await call(
      router.updateBlock,
      { block: { workedMinutes: null }, blockId: first.id },
      { context }
    );
    expect(slot(reopened)).toEqual(["2026-12-13", "09:00:00", 60]);

    await expect(
      call(
        router.updateBlock,
        { block: { workedMinutes: 10 }, blockId: first.id },
        { context: otherContext }
      )
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("adding a block to an unscheduled task schedules it", async () => {
    const task = await create({ title: "Inbox" });
    await expect(
      call(
        router.addBlock,
        {
          block: at("2026-12-14", "09:00", 30),
          confirmBlock: { blockId: null, workedMinutes: 30 },
          taskId: task.id,
        },
        { context }
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const scheduled = await call(
      router.addBlock,
      { block: at("2026-12-14", "09:00", 30), taskId: task.id },
      { context }
    );
    expect(scheduled.blocks).toEqual([]);
    expect(slot(scheduled)).toEqual(["2026-12-14", "09:00:00", 30]);
  });
});
