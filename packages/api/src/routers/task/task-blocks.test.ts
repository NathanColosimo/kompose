import { describe, expect, test } from "bun:test";
import { uuidv7 } from "uuidv7";
import type { Task } from "./contract";
import { newUser } from "./user-fixture.test";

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

const monday9 = {
  durationMinutes: 120,
  startDate: "2026-12-14",
  startTime: "09:00:00",
};
const tuesday9 = { ...monday9, startDate: "2026-12-15" };
const wednesday9 = {
  ...monday9,
  durationMinutes: 60,
  startDate: "2026-12-16",
};

// Run with a migrated scratch DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)("task blocks", () => {
  test("Add time keeps both IDs and the task follows the first open block or the last if all are done", async () => {
    const api = await newUser();
    const task = await api.create({ ...monday9, title: "Prepare slides" });
    const firstBlockId = uuidv7();
    const id = uuidv7();
    const add = {
      taskId: task.id,
      firstBlockId,
      block: { ...tuesday9, id },
    };
    await api.addBlock(add);
    // An app sends it again when the answer got lost.
    const added = await api.addBlock(add);
    expect(added.blocks.map((block) => block.id)).toEqual([firstBlockId, id]);
    expect(blockSlots(added)).toEqual([
      ["2026-12-14", "09:00:00", 120, false],
      ["2026-12-15", "09:00:00", 120, false],
    ]);
    expect(slot(added)).toEqual(slot(task));

    const mark = (blockId: string, done: boolean) =>
      api.updateBlock({ taskId: task.id, blockId, block: { done } });
    await mark(id, true);
    const allDone = await mark(firstBlockId, true);
    expect(slot(allDone)).toEqual(["2026-12-15", "09:00:00", 120]);
    expect(slot(await mark(firstBlockId, false))).toEqual(slot(task));
  });

  test("splits a task, and its row follows the next open block as blocks are marked done and moved", async () => {
    const api = await newUser();
    const task = await api.create({ ...monday9, title: "Plan launch" });
    const split = await api.split({
      blocks: [monday9, tuesday9, wednesday9],
      taskId: task.id,
    });
    expect(slot(split)).toEqual(["2026-12-14", "09:00:00", 120]);
    const [monday, tuesday] = split.blocks;
    if (!(monday && tuesday)) {
      throw new Error("No blocks");
    }

    const done = await api.updateBlock({
      block: { done: true },
      blockId: monday.id,
      taskId: task.id,
    });
    expect(slot(done)).toEqual(["2026-12-15", "09:00:00", 120]);

    const moved = await api.updateBlock({
      block: { durationMinutes: 30, startDate: "2026-12-18" },
      blockId: tuesday.id,
      taskId: task.id,
    });
    expect(blockSlots(moved)).toEqual([
      ["2026-12-14", "09:00:00", 120, true],
      ["2026-12-16", "09:00:00", 60, false],
      ["2026-12-18", "09:00:00", 30, false],
    ]);
    expect(slot(moved)).toEqual(["2026-12-16", "09:00:00", 60]);

    const stranger = await newUser();
    await expect(
      stranger.updateBlock({
        block: { done: true },
        blockId: tuesday.id,
        taskId: task.id,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      api.split({ blocks: [monday9, tuesday9], taskId: task.id })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  test("a task with blocks refuses a new start from a plain update, and takes its other edits", async () => {
    const api = await newUser();
    const task = await api.create({ ...monday9, title: "Draft" });
    await api.addBlock({ block: tuesday9, taskId: task.id });
    const update = (fields: Parameters<typeof api.update>[0]["task"]) =>
      api.update({ id: task.id, scope: "this", task: fields });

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

  test("a block's length is held to 24 hours, and an update has to change something", async () => {
    const api = await newUser();
    const task = await api.create({ ...monday9, title: "Draft" });
    const { blocks } = await api.split({
      blocks: [monday9, tuesday9],
      taskId: task.id,
    });
    const update = (block: Parameters<typeof api.updateBlock>[0]["block"]) =>
      api.updateBlock({ block, blockId: blocks[0]?.id ?? "", taskId: task.id });

    await expect(update({})).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(update({ durationMinutes: 1441 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect((await update({ durationMinutes: 1440 })).durationMinutes).toBe(
      1440
    );
  });

  test("a repeating task can't have blocks", async () => {
    const api = await newUser();
    const task = await api.create({
      ...monday9,
      recurrence: { freq: "DAILY", interval: 1, until: "2026-12-16" },
      title: "Standup",
    });
    await expect(
      api.split({ blocks: [monday9, tuesday9], taskId: task.id })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      api.addBlock({ block: tuesday9, taskId: task.id })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  test("parallel deletes leave the task on the remaining block", async () => {
    const api = await newUser();
    const task = await api.create({ title: "Draft" });
    const { blocks } = await api.split({
      blocks: [monday9, tuesday9, wednesday9],
      taskId: task.id,
    });
    await Promise.all(
      blocks
        .slice(0, 2)
        .map(({ id }) => api.deleteBlock({ blockId: id, taskId: task.id }))
    );
    expect(slot(await api.get({ id: task.id }))).toEqual([
      "2026-12-16",
      "09:00:00",
      60,
    ]);
  });

  test("deleting a block moves the task on, and the last one leaves it where it was", async () => {
    const api = await newUser();
    const task = await api.create({ ...monday9, title: "Review" });
    const { blocks } = await api.addBlock({ block: tuesday9, taskId: task.id });
    const [monday, tuesday] = blocks;
    if (!(monday && tuesday)) {
      throw new Error("No blocks");
    }

    const one = await api.deleteBlock({ blockId: monday.id, taskId: task.id });
    expect(blockSlots(one)).toEqual([["2026-12-15", "09:00:00", 120, false]]);
    expect(slot(one)).toEqual(["2026-12-15", "09:00:00", 120]);

    const none = await api.deleteBlock({
      blockId: tuesday.id,
      taskId: task.id,
    });
    expect(none.blocks).toEqual([]);
    expect(slot(none)).toEqual(["2026-12-15", "09:00:00", 120]);
  });
});
