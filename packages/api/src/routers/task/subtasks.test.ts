import { describe, expect, mock, test } from "bun:test";
import type { InferContractRouterInputs } from "@orpc/contract";
import { ORPCError } from "@orpc/server";
import type { SQL } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { Temporal } from "temporal-polyfill";
import { createTestUser } from "../user-fixture.test";
import type { taskContract } from "./contract";

type Input = InferContractRouterInputs<typeof taskContract>;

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
  const { taskRouter } = await import("./router");
  const { tagRouter } = await import("../tag/router");
  const { context } = await createTestUser();

  return {
    create: async (input: Input["create"]) =>
      (await call(taskRouter.create, input, { context }))[0] ??
      expect.unreachable(),
    createTag: () =>
      call(tagRouter.create, { icon: "Home", name: "Home" }, { context }),
    delete: (taskId: string) =>
      call(taskRouter.delete, { id: taskId, scope: "this" }, { context }),
    list: (params: NonNullable<Input["list"]>["params"]) =>
      call(taskRouter.list, { params }, { context }),
    reorderSubtasks: (input: Input["reorderSubtasks"]) =>
      call(taskRouter.reorderSubtasks, input, { context }),
    update: (input: Input["update"]) =>
      call(taskRouter.update, input, { context }),
  };
}

/** The error a call failed with, for a call expected to fail. */
async function failure(promise: Promise<unknown>) {
  const error = await promise.then(
    () => expect.unreachable(),
    (caught: unknown) => caught
  );
  if (!(error instanceof ORPCError)) {
    throw error;
  }
  return error;
}

/**
 * What two saves end with when they're made while `change` is being saved. The
 * second starts, and then `change` is done, once every save so far waits for a
 * lock, or after a second.
 */
async function saveDuring(
  change: SQL,
  first: () => Promise<unknown>,
  second: () => Promise<unknown>
) {
  const { db } = await import("@kompose/db/legacy");
  const end = (save: () => Promise<unknown>) =>
    save().then(
      () => "saved",
      (error: Error) => error.message
    );
  const ends = await db.transaction(async (tx) => {
    const untilWaiting = (saves: number) =>
      tx.execute(
        sql.raw(`do $$ begin
          for i in 1..100 loop
            exit when (select count(*) from pg_locks where not granted) >= ${saves};
            perform pg_sleep(0.01);
          end loop;
        end $$`)
      );
    await tx.execute(change);
    const firstEnd = end(first);
    await untilWaiting(1);
    const secondEnd = end(second);
    await untilWaiting(2);
    return [firstEnd, secondEnd];
  });
  return Promise.all(ends);
}

const byId = <T extends { id: string }>(tasks: T[], id: string) =>
  tasks.find((task) => task.id === id) ?? expect.unreachable();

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
      (await api.list({ parentTaskId: parent.id })).map(({ id }) => id)
    ).toEqual([draft.id]);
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
    expect(created?.message).toContain("2026-12-10 to 2026-12-20");
    expect(await api.list({ parentTaskId: parent.id })).toEqual([subtask]);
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
      (await api.list({})).filter((task) => task.seriesMasterId !== null)
    ).toHaveLength(3);
  });

  test.each([
    {
      change: (id: string) => sql`delete from task where id = ${id}`,
      message: "Parent task not found.",
      name: "deleted",
    },
    {
      change: (id: string) =>
        sql`update task set series_master_id = id where id = ${id}`,
      message: "Repeating tasks can't have subtasks or be one.",
      name: "given a repeat",
    },
  ])(
    "no subtask goes under a parent that is just being $name",
    async ({ change, message }) => {
      const api = await newUser();
      const parent = await api.create(project);
      const other = await api.create({ title: "Other" });
      const ends = await saveDuring(
        change(parent.id),
        () => api.create({ parentTaskId: parent.id, title: "Draft" }),
        () =>
          api.update({
            id: other.id,
            scope: "this",
            task: { parentTaskId: parent.id },
          })
      );
      expect(ends).toEqual([message, message]);
    }
  );

  test("a parent gets no repeat while a subtask is just being added", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    const tag = await api.createTag();
    // The new subtask waits for its tag, and the repeat for the subtask.
    const ends = await saveDuring(
      sql`select from tag where id = ${tag.id} for update`,
      () =>
        api.create({
          parentTaskId: parent.id,
          tagIds: [tag.id],
          title: "Draft",
        }),
      () =>
        api.update({
          id: parent.id,
          scope: "this",
          task: { recurrence: { count: 3, freq: "DAILY", interval: 1 } },
        })
    );
    expect(ends).toEqual([
      "saved",
      "Repeating tasks can't have subtasks or be one.",
    ]);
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
    expect(byId(await api.list({}), parent.id).startDate?.toString()).toBe(
      "2026-12-10"
    );

    const changed = await api.update({
      id: parent.id,
      moveSubtasksInside: true,
      scope: "this",
      task: dates,
    });
    expect(changed.map(({ id }) => id).sort()).toEqual(
      [parent.id, early.id].sort()
    );
    const moved = byId(changed, early.id);
    expect(moved.startDate?.toString()).toBe("2026-12-15");
    expect(moved.dueDate?.toString()).toBe("2026-12-15");
    expect(byId(await api.list({}), inside.id).startDate?.toString()).toBe(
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
    expect(byId(await api.list({}), subtask.id).startDate?.toString()).toBe(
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
    expect(byId(await api.list({}), open.id).status).toBe("todo");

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
    expect(byId(await api.list({}), done.id).updatedAt).toEqual(done.updatedAt);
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
      // A task that isn't the parent's subtask is left alone.
      subtaskIds: [draft.id, outline.id, other.id],
    });
    await api.create({ parentTaskId: parent.id, title: "Proofread" });

    const tasks = await api.list({});
    expect(
      tasks
        .filter((task) => task.parentTaskId === parent.id)
        .sort(
          (a, b) =>
            a.subtaskPosition - b.subtaskPosition ||
            Temporal.Instant.compare(a.createdAt, b.createdAt)
        )
        .map(({ title }) => title)
    ).toEqual(["Draft", "Outline", "Proofread"]);
    expect(byId(tasks, other.id).subtaskPosition).toBe(0);
    // Reordering isn't an edit: the update time orders the Inbox.
    expect(byId(tasks, draft.id).updatedAt).toEqual(draft.updatedAt);
  });

  test("deleting a parent deletes its subtasks", async () => {
    const api = await newUser();
    const parent = await api.create(project);
    await api.create({ parentTaskId: parent.id, title: "Step" });
    const kept = await api.create({ title: "Unrelated" });
    await api.delete(parent.id);
    expect((await api.list({})).map(({ id }) => id)).toEqual([kept.id]);
  });
});
