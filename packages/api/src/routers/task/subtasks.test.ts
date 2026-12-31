import { describe, expect, test } from "bun:test";
import { ORPCError } from "@orpc/server";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { moveSubtaskInsideParent } from "./subtasks";
import { newUser } from "./user-fixture.test";

/** The error a call failed with, for a call expected to fail. */
async function failure(promise: Promise<unknown>) {
  const failed = await promise.then(
    () => expect.unreachable(),
    (error: unknown) => error
  );
  if (!(failed instanceof ORPCError)) {
    throw failed;
  }
  return failed;
}

const byId = <T extends { id: string }>(tasks: T[], id: string) =>
  tasks.find((task) => task.id === id) ?? expect.unreachable();

function waitForBlockedWrite(
  sql: (query: TemplateStringsArray) => Promise<unknown[]>
) {
  return expect
    .poll(
      () => sql`
        select 1 from pg_locks
        where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))`
    )
    .not.toHaveLength(0);
}

test("moving open blocks onto one day changes which time and length the subtask shows", () => {
  const day = Temporal.PlainDate.from("2026-12-17");
  const block = (id: string, hour: number, durationMinutes: number) => ({
    durationMinutes,
    id,
    startDate: day.add({ days: 1 }),
    startTime: Temporal.PlainTime.from({ hour }),
    done: false,
  });
  const moved = moveSubtaskInsideParent(
    {
      blocks: [
        { ...block("record", 8, 90), done: true },
        block("z", 15, 60),
        { ...block("a", 9, 30), startDate: day.add({ days: 2 }) },
        { ...block("B", 9, 20), startDate: day.add({ days: 3 }) },
      ],
      startDate: day.add({ days: 1 }),
      dueDate: null,
    },
    { blocks: [], startDate: null, dueDate: day }
  );
  expect(moved.blocks.map(({ id }) => id)).toEqual(["B", "a", "z", "record"]);
  expect(moved.startDate?.toString()).toBe("2026-12-17");
  expect(moved.startTime?.toString()).toBe("09:00:00");
  expect(moved.durationMinutes).toBe(20);
});

// Run with a migrated scratch DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)("subtasks", () => {
  const project = {
    dueDate: "2026-12-20",
    startDate: "2026-12-10",
    title: "English project 4",
  };

  test("a subtask inside its parent's dates is created and listed under it", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    expect(parent.parentTaskId).toBeNull();
    const draft = await api.create({
      dueDate: "2026-12-20",
      parentTaskId: parent.id,
      startDate: "2026-12-10",
      title: "Draft",
    });
    await api.create({ title: "Unrelated" });
    expect(draft.parentTaskId).toBe(parent.id);
    expect(
      (await api.search({ parentTaskId: parent.id })).map(({ id }) => id)
    ).toEqual([draft.id]);
  });

  test("an item made a subtask leaves its parent's checklist, both or neither", async () => {
    const api = await newUser();
    const outline = { done: true, text: "Outline" };
    const draft = { done: false, text: "Draft" };
    const parent = await api.create({
      ...project,
      checklist: [outline, draft],
    });
    const items = async () => (await api.get({ id: parent.id })).checklist;
    const subtask = {
      id: uuidv7(),
      parentChecklist: [draft],
      parentTaskId: parent.id,
      title: "Outline",
    };
    // Postgres can't store this text, so the second of the two writes fails.
    const refused = [{ ...draft, text: "\u0000" }];
    await expect(
      api.create({ ...subtask, parentChecklist: refused })
    ).rejects.toThrow();
    expect(await api.search({ parentTaskId: parent.id })).toEqual([]);
    expect(await items()).toEqual([outline, draft]);

    await api.create(subtask);
    expect(await items()).toEqual([draft]);
    // Sent again, it leaves the list as it's become since.
    await api.update({ id: parent.id, scope: "this", task: { checklist: [] } });
    await api.create(subtask);
    expect(await items()).toEqual([]);
  });

  test("a subtask's dates must stay inside its parent's", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    const subtask = await api.create({
      parentTaskId: parent.id,
      startDate: "2026-12-15",
      title: "Read",
    });
    const elsewhere = await api.create({
      startDate: "2027-01-01",
      title: "Next year",
    });
    const refused = [
      api.create({
        parentTaskId: parent.id,
        startDate: "2026-12-21",
        title: "Too late",
      }),
      api.update({
        id: subtask.id,
        scope: "this",
        task: { startDate: "2026-12-25" },
      }),
      api.update({
        id: subtask.id,
        scope: "this",
        task: { parentTaskId: elsewhere.id },
      }),
    ];
    const [created] = await Promise.all(refused.map(failure));
    expect(created?.code).toBe("BAD_REQUEST");
    expect(created?.message).toContain(
      "Outside English project 4 range: start Dec 10 - due Dec 20"
    );
    expect(await api.search({ parentTaskId: parent.id })).toEqual([subtask]);
  });

  test("a subtask can leave its parent, and its dates with it", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    const subtask = await api.create({
      parentTaskId: parent.id,
      title: "Step",
    });
    const [detached] = await api.update({
      id: subtask.id,
      scope: "this",
      task: { parentTaskId: null, startDate: "2027-06-01" },
    });
    expect(detached?.parentTaskId).toBeNull();
    expect(detached?.startDate?.toString()).toBe("2027-06-01");
  });

  test("subtasks are one level deep", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    const subtask = await api.create({
      parentTaskId: parent.id,
      title: "Outline",
    });
    const other = await api.create({ title: "Other" });
    const refused = [
      api.create({ parentTaskId: subtask.id, title: "Nested" }),
      api.update({
        id: parent.id,
        scope: "this",
        task: { parentTaskId: other.id },
      }),
      api.update({
        id: other.id,
        scope: "this",
        task: { parentTaskId: other.id },
      }),
    ];
    for (const error of await Promise.all(refused.map(failure))) {
      expect(error.code).toBe("BAD_REQUEST");
    }
  });

  test("a parent must be one of the user's tasks", async () => {
    const api = await newUser();
    const stranger = await newUser();
    const theirs = await stranger.create({ title: "Not yours" });
    const error = await failure(
      api.create({ parentTaskId: theirs.id, title: "Sneaky" })
    );
    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toBe("Parent task not found.");
  });

  test("repeating tasks can't have subtasks or be one", async () => {
    const api = await newUser();
    const daily = { count: 3, freq: "DAILY", interval: 1 } as const;
    const parent = await api.create(project);
    const subtask = await api.create({
      parentTaskId: parent.id,
      startDate: "2026-12-11",
      title: "Daily reading",
    });
    const series = await api.create({
      recurrence: daily,
      startDate: "2026-12-10",
      title: "Standup",
    });
    const refused = [
      api.create({
        parentTaskId: parent.id,
        recurrence: daily,
        startDate: "2026-12-11",
        title: "Repeating subtask",
      }),
      api.create({ parentTaskId: series.id, title: "Under a series" }),
      api.update({
        id: parent.id,
        scope: "this",
        task: { recurrence: daily },
      }),
      api.update({
        id: subtask.id,
        scope: "this",
        task: { recurrence: daily },
      }),
      api.update({
        id: series.id,
        scope: "following",
        task: { parentTaskId: parent.id },
      }),
    ];
    for (const error of await Promise.all(refused.map(failure))) {
      expect(error.code).toBe("BAD_REQUEST");
      expect(error.message).toBe(
        "Repeating tasks can't have subtasks or be one."
      );
    }
    // The refused conversions left no occurrences behind.
    expect(
      (await api.search({})).filter((task) => task.seriesMasterId !== null)
    ).toHaveLength(3);
  });

  test("new dates that leave subtasks outside are refused, unless asked to move them", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    const early = await api.create({
      dueDate: "2026-12-12",
      parentTaskId: parent.id,
      startDate: "2026-12-11",
      title: "Early",
    });
    const late = await api.create({
      dueDate: "2026-12-20",
      parentTaskId: parent.id,
      title: "Late",
    });
    const inside = await api.create({
      parentTaskId: parent.id,
      startDate: "2026-12-16",
      title: "Late enough",
    });
    const dates = { dueDate: "2026-12-18", startDate: "2026-12-15" };

    const error = await failure(
      api.update({ id: parent.id, scope: "this", task: dates })
    );
    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toContain("Early");
    expect(error.message).not.toContain("Late enough");
    expect(byId(await api.search({}), parent.id).startDate?.toString()).toBe(
      "2026-12-10"
    );

    const changed = await api.update({
      id: parent.id,
      moveSubtasksInside: true,
      scope: "this",
      task: dates,
    });
    expect(changed[0]?.title).toBe(project.title);
    expect(changed.map(({ id }) => id).sort()).toEqual(
      [parent.id, early.id, late.id].sort()
    );
    const moved = byId(changed, early.id);
    expect(moved.updatedAt.equals(byId(changed, late.id).updatedAt)).toBe(true);
    expect(moved.updatedAt.equals(byId(changed, parent.id).updatedAt)).toBe(
      true
    );
    expect(moved.startDate?.toString()).toBe("2026-12-15");
    expect(moved.dueDate?.toString()).toBe("2026-12-15");
    expect(byId(await api.search({}), inside.id).startDate?.toString()).toBe(
      "2026-12-16"
    );
  });

  test("subtasks moved inside a parent that starts after its due date stay inside", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    const subtask = await api.create({
      parentTaskId: parent.id,
      startDate: "2026-12-12",
      title: "Read",
    });

    // As "Do today" leaves an overdue task.
    const moved = await api.update({
      id: parent.id,
      moveSubtasksInside: true,
      scope: "this",
      task: { startDate: "2026-12-22" },
    });
    expect(byId(moved, subtask.id).startDate?.toString()).toBe("2026-12-22");

    // A later edit of the parent finds nothing outside.
    await api.update({
      id: parent.id,
      scope: "this",
      task: { title: "Renamed" },
    });
    expect(byId(await api.search({}), subtask.id).startDate?.toString()).toBe(
      "2026-12-22"
    );
  });

  test("completing a parent completes its subtasks only when asked", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    const open = await api.create({
      parentTaskId: parent.id,
      title: "Open",
    });
    const done = await api.create({
      parentTaskId: parent.id,
      status: "done",
      title: "Done",
    });

    await api.update({
      id: parent.id,
      scope: "this",
      task: { status: "done" },
    });
    expect(byId(await api.search({}), open.id).status).toBe("todo");

    const changed = await api.update({
      completeOpenSubtasks: true,
      id: parent.id,
      scope: "this",
      task: { status: "done" },
    });
    expect(byId(changed, open.id)).toMatchObject({
      completedAt: expect.any(Temporal.Instant),
      status: "done",
    });
    expect(byId(await api.search({}), done.id).updatedAt).toEqual(
      done.updatedAt
    );
  });

  test("reorderSubtasks orders a parent's subtasks, and new ones follow", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    const outline = await api.create({
      parentTaskId: parent.id,
      title: "Outline",
    });
    const draft = await api.create({
      parentTaskId: parent.id,
      title: "Draft",
    });
    const other = await api.create({ title: "Other" });
    await api.reorderSubtasks({
      parentTaskId: parent.id,
      // The last occurrence wins. An unrelated task still takes up a slot.
      subtaskIds: [draft.id, outline.id, other.id, outline.id.toUpperCase()],
    });
    await api.create({ parentTaskId: parent.id, title: "Proofread" });

    const tasks = await api.search({});
    expect(
      tasks
        .filter((task) => [task.id, task.parentTaskId].includes(parent.id))
        .map(({ title }) => title)
    ).toEqual([parent.title, "Draft", "Outline", "Proofread"]);
    expect(byId(tasks, draft.id).subtaskPosition).toBe(-4);
    expect(byId(tasks, outline.id).subtaskPosition).toBe(-1);
    expect(byId(tasks, other.id).subtaskPosition).toBe(0);
    // Reordering isn't an edit.
    expect(byId(tasks, draft.id).updatedAt).toEqual(draft.updatedAt);
  });

  test("a reorder waiting on another edit saves the whole order at once", async () => {
    const api = await newUser();
    const { id: parentTaskId } = await api.create(project);
    const a = await api.create({ parentTaskId, title: "A" });
    const b = await api.create({ parentTaskId, title: "B" });
    const c = await api.create({ parentTaskId, title: "C" });
    const reorder = (subtaskIds: string[]) =>
      api.reorderSubtasks({ parentTaskId, subtaskIds });
    const positions = async () => {
      const tasks = await api.search({ parentTaskId });
      return [a, b, c].map(({ id }) => byId(tasks, id).subtaskPosition);
    };
    await reorder([a.id, b.id, c.id]);

    // Another client is saving CBA. BAC must restore C even though C
    // already looks last when the request starts.
    const pending = await api.db.$client.begin(async (sql) => {
      await sql`update task set subtask_position = -1 where id = ${a.id}`;
      await sql`update task set subtask_position = -3 where id = ${c.id}`;
      const save = reorder([b.id, a.id, c.id]);
      await waitForBlockedWrite(sql);
      return { save, visible: await positions() };
    });
    await pending.save;
    expect(pending.visible).toEqual([-3, -2, -1]);
    expect(await positions()).toEqual([-2, -3, -1]);
  });

  test("a reorder lets a parent deletion finish cascading to its subtasks", async () => {
    const api = await newUser();
    const { id: parentTaskId } = await api.create(project);
    const a = await api.create({ parentTaskId, title: "A" });
    const b = await api.create({ parentTaskId, title: "B" });

    const pending = await api.db.$client.begin(async (sql) => {
      // A cascade can reach B before A, opposite to the reorder's lock order.
      await sql`select id from task where id in (${parentTaskId}, ${b.id}) for update`;
      const save = api.reorderSubtasks({
        parentTaskId,
        subtaskIds: [b.id, a.id],
      });
      await waitForBlockedWrite(sql);
      await sql`delete from task where id = ${parentTaskId}`;
      return { save };
    });
    expect(await pending.save).toBeNull();
    expect(await api.search({})).toEqual([]);
  });

  const at = (startDate: string) => ({
    durationMinutes: 60,
    startDate,
    startTime: "09:00:00",
  });

  test("a subtask's blocks must stay inside its parent's dates", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    const subtask = await api.create({
      ...at("2026-12-11"),
      parentTaskId: parent.id,
      title: "Draft",
    });
    const { blocks } = await api.split({
      blocks: [at("2026-12-11"), at("2026-12-14")],
      taskId: subtask.id,
    });
    const whole = await api.create({
      ...at("2026-12-20"),
      parentTaskId: parent.id,
      title: "Proofread",
    });
    const refused = [
      api.split({
        blocks: [at("2026-12-20"), at("2026-12-21")],
        taskId: whole.id,
      }),
      api.addBlock({ block: at("2026-12-21"), taskId: subtask.id }),
      // In upper case, which Postgres matches too.
      api.updateBlock({
        block: { startDate: "2026-12-09" },
        blockId: blocks[0]?.id.toUpperCase() ?? "",
        taskId: subtask.id,
      }),
    ];
    for (const error of await Promise.all(refused.map(failure))) {
      expect(error.code).toBe("BAD_REQUEST");
      expect(error.message).toContain(
        "Outside English project 4 range: start Dec 10 - due Dec 20"
      );
    }
    const subtasks = await api.search({ parentTaskId: parent.id });
    expect(byId(subtasks, subtask.id).blocks).toEqual(blocks);
    expect(byId(subtasks, whole.id).blocks).toEqual([]);
  });

  test("a parent's last block can't be deleted when its day would leave a subtask outside", async () => {
    const api = await newUser();
    const parent = await api.create({ ...project, ...at("2026-12-10") });
    await api.create({
      parentTaskId: parent.id,
      startDate: "2026-12-11",
      title: "Outline",
    });
    const { blocks } = await api.split({
      blocks: [at("2026-12-10"), at("2026-12-11"), at("2026-12-12")],
      taskId: parent.id,
    });
    const [first, second, last] = blocks.map(({ id }) => ({
      blockId: id,
      taskId: parent.id,
    }));
    if (!(first && second && last)) {
      return expect.unreachable();
    }
    await api.deleteBlock(first);
    await api.deleteBlock(second);

    const error = await failure(
      api.deleteBlock({ ...last, blockId: last.blockId.toUpperCase() })
    );
    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toContain("Outline");
    expect(
      byId(await api.search({}), parent.id).blocks.map(({ id }) => id)
    ).toEqual([last.blockId]);
  });

  test("a subtask's last block can't be deleted when it was worked outside the parent's dates", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    const subtask = await api.create({
      ...at("2026-12-11"),
      parentTaskId: parent.id,
      title: "Draft",
    });
    const { blocks } = await api.addBlock({
      block: at("2026-12-14"),
      taskId: subtask.id,
    });
    const [worked, open] = blocks.map(({ id }) => ({
      blockId: id,
      taskId: subtask.id,
    }));
    if (!(worked && open)) {
      return expect.unreachable();
    }
    await api.updateBlock({ ...worked, block: { done: true } });
    await api.update({
      id: parent.id,
      scope: "this",
      task: { startDate: "2026-12-13" },
    });
    await api.deleteBlock(open);

    const error = await failure(api.deleteBlock(worked));
    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toContain(
      "Outside English project 4 range: start Dec 13 - due Dec 20"
    );
  });

  test("an overdue parent can't be split while a subtask is on its start day", async () => {
    const api = await newUser();
    const parent = await api.create({ ...project, ...at("2026-12-22") });
    await api.create({
      parentTaskId: parent.id,
      startDate: "2026-12-22",
      title: "Read",
    });
    const error = await failure(
      api.split({
        blocks: [at("2026-12-22"), at("2026-12-23")],
        taskId: parent.id,
      })
    );
    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toContain("Read");
  });

  test("moving subtasks inside moves their planned blocks and keeps the worked ones", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    const subtask = await api.create({
      ...at("2026-12-11"),
      parentTaskId: parent.id,
      title: "Draft",
    });
    const { blocks } = await api.addBlock({
      block: { ...at("2026-12-19"), startTime: "14:00:00" },
      taskId: subtask.id,
    });
    await api.updateBlock({
      block: { done: true },
      blockId: blocks[0]?.id ?? expect.unreachable(),
      taskId: subtask.id,
    });
    await api.addBlock({
      block: { ...at("2026-12-20"), durationMinutes: 30 },
      taskId: subtask.id,
    });

    // Only the worked block is outside these.
    await api.update({
      id: parent.id,
      scope: "this",
      task: { startDate: "2026-12-13" },
    });
    const shrink = {
      id: parent.id,
      scope: "this",
      task: { dueDate: "2026-12-18" },
    } as const;
    expect((await failure(api.update(shrink))).message).toContain("Draft");

    const changed = await api.update({ ...shrink, moveSubtasksInside: true });
    const moved = byId(changed, subtask.id);
    expect(moved.blocks.map(({ startDate }) => startDate.toString())).toEqual([
      "2026-12-11",
      "2026-12-18",
      "2026-12-18",
    ]);
    // Both open blocks are on the 18th now, so the 9 AM one is next.
    expect(moved.durationMinutes).toBe(30);
    expect(moved.startTime?.toString()).toBe("09:00:00");
  });

  test("moving subtasks respects concurrent edits to their blocks", async () => {
    const api = await newUser();
    const { id } = await api.create(project);
    const draft = await api.create({ parentTaskId: id, title: "Draft" });
    const { blocks } = await api.split({
      blocks: [
        at("2026-12-15"),
        { ...at("2026-12-16"), startTime: "10:00:00", durationMinutes: 30 },
      ],
      taskId: draft.id,
    });
    const createWithOneBlock = async (title: string) => {
      const task = await api.create({ parentTaskId: id, title });
      const added = await api.addBlock({
        taskId: task.id,
        block: at("2026-12-15"),
      });
      return {
        taskId: task.id,
        blockId: added.blocks[0]?.id ?? expect.unreachable(),
      };
    };
    const outline = await createWithOneBlock("Outline");
    const notes = await createWithOneBlock("Notes");
    const slides = await api.create({
      ...at("2026-12-15"),
      parentTaskId: id,
      title: "Slides",
    });
    const sibling = await api.create({
      ...at("2026-12-16"),
      parentTaskId: id,
      title: "Review",
    });

    // Hold the first subtask the parent moves until the other client saves.
    const pending = await api.db.$client.begin(async (sql) => {
      await sql`select id from task where id = ${sibling.id} for update`;
      const move = api.update({
        id,
        moveSubtasksInside: true,
        scope: "this",
        task: { dueDate: "2026-12-14" },
      });
      await waitForBlockedWrite(sql);
      await api.updateBlock({
        block: { done: true },
        blockId: blocks[0]?.id ?? expect.unreachable(),
        taskId: draft.id,
      });
      await api.deleteBlock(outline);
      await api.updateBlock({ ...notes, block: { startDate: "2026-12-12" } });
      await api.addBlock({ taskId: slides.id, block: at("2026-12-16") });
      return { move };
    });
    const changed = await pending.move;
    const saved = byId(changed, draft.id);
    expect(saved.startDate?.toString()).toBe("2026-12-14");
    expect(saved.startTime?.toString()).toBe("10:00:00");
    expect(saved.durationMinutes).toBe(30);
    expect(saved.blocks[1]?.startDate.toString()).toBe("2026-12-15");
    expect(saved.blocks[1]?.done).toBe(true);
    expect(saved.updatedAt).toEqual(byId(changed, id).updatedAt);

    const plain = byId(changed, outline.taskId);
    expect(plain.blocks).toHaveLength(0);
    expect(plain.startDate?.toString()).toBe("2026-12-14");

    const moved = byId(changed, notes.taskId);
    expect(moved.blocks[0]?.startDate.toString()).toBe("2026-12-12");
    expect(moved.startDate?.toString()).toBe("2026-12-12");

    const added = byId(changed, slides.id);
    expect(added.startDate?.toString()).toBe("2026-12-14");
    expect(added.blocks.map((block) => block.startDate.toString())).toEqual([
      "2026-12-14",
      "2026-12-14",
    ]);
  });

  test("a parent that moves on to its next block doesn't leave its subtasks outside", async () => {
    const api = await newUser();
    const parent = await api.create({ ...project, ...at("2026-12-10") });
    const subtask = await api.create({
      parentTaskId: parent.id,
      startDate: "2026-12-11",
      title: "Outline",
    });
    const { blocks } = await api.addBlock({
      block: at("2026-12-15"),
      taskId: parent.id,
    });
    const worked = await api.updateBlock({
      block: { done: true },
      blockId: blocks[0]?.id ?? expect.unreachable(),
      taskId: parent.id,
    });
    expect(worked.startDate?.toString()).toBe("2026-12-15");

    const renamed = await Promise.all(
      [parent.id, subtask.id].map((id) =>
        api.update({ id, scope: "this", task: { title: "Renamed" } })
      )
    );
    expect(renamed.flat().map(({ title }) => title)).toEqual([
      "Renamed",
      "Renamed",
    ]);
  });

  test("deleting a parent deletes its subtasks", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    await api.create({ parentTaskId: parent.id, title: "Step" });
    const kept = await api.create({ title: "Unrelated" });
    await api.delete({ id: parent.id, scope: "this" });
    expect((await api.search({})).map(({ id }) => id)).toEqual([kept.id]);
  });
});
