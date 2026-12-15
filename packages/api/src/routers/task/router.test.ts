import { describe, expect, mock, test } from "bun:test";
import type { InferContractRouterInputs } from "@orpc/contract";
import { ORPCError } from "@orpc/server";
import { createTestUser } from "../user-fixture.test";
import type { TaskUpdateDecoded, taskContract } from "./contract";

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
  const { context } = await createTestUser();

  return {
    create: async (input: Input["create"]) =>
      (await call(taskRouter.create, input, { context }))[0] ??
      expect.unreachable(),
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

const byId = <T extends { id: string }>(tasks: T[], id: string) =>
  tasks.find((task) => task.id === id) ?? expect.unreachable();

// Run with a migrated scratch DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)("tasks router", () => {
  test("stamps the update time, unless the update gives one", async () => {
    const api = await newUser();
    const { taskSelectCodec, taskUpdateCodec } = await import("./contract");
    const before = taskSelectCodec.parse(
      await api.create({ title: "Buy milk" })
    );
    const update = async (task: TaskUpdateDecoded) => {
      const [updated] = await api.update({
        id: before.id,
        scope: "this",
        task: taskUpdateCodec.encode(task),
      });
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
  });

  test("completedAt follows status changes and nothing else", async () => {
    const api = await newUser();
    const task = await api.create({ title: "File taxes" });
    expect(task.completedAt).toBeNull();
    const update = async (edit: Input["update"]["task"]) =>
      byId(
        await api.update({ id: task.id, scope: "this", task: edit }),
        task.id
      ).completedAt;

    const completedAt = await update({ status: "done" });
    expect(completedAt).not.toBeNull();
    // Edits that keep the status, even ones resending it, don't move it.
    expect(await update({ status: "done", title: "File the taxes" })).toBe(
      completedAt
    );
    expect(await update({ status: "todo" })).toBeNull();
  });

  test("a task created done is stamped", async () => {
    const api = await newUser();
    const done = await api.create({ status: "done", title: "Already done" });
    expect(done.completedAt).not.toBeNull();
  });

  test("completedAtMin and completedAtMax bound completion inclusively, at any offset", async () => {
    const api = await newUser();
    const { db } = await import("@kompose/db/legacy");
    const { taskTable } = await import("@kompose/db/schema/task");
    const { eq } = await import("drizzle-orm");
    // Marks a task done at `completedAt`, which no client can choose.
    const doneAt = async (title: string, completedAt: string) => {
      const task = await api.create({ title });
      await db
        .update(taskTable)
        .set({ completedAt, status: "done" })
        .where(eq(taskTable.id, task.id));
    };
    // 23:59 on Dec 6 and 00:00 on Dec 7 in New York.
    await doneAt("Dec 6", "2026-12-07T04:59:00Z");
    await doneAt("Dec 7", "2026-12-07T05:00:00Z");
    await doneAt("Dec 8", "2026-12-08T17:00:00Z");
    const titles = async (params: Parameters<typeof api.list>[0]) =>
      (await api.list(params)).map(({ title }) => title).sort();

    expect(
      await titles({
        completedAtMax: "2026-12-07T00:00:00-05:00",
        completedAtMin: "2026-12-07T00:00:00-05:00",
      })
    ).toEqual(["Dec 7"]);
    expect(await titles({ completedAtMin: "2026-12-07T05:00:00Z" })).toEqual([
      "Dec 7",
      "Dec 8",
    ]);
  });

  describe("subtasks", () => {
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

    test("a subtask outside its parent's dates is refused and not saved", async () => {
      const api = await newUser();
      const parent = await api.create(project);
      const error = await failure(
        api.create({
          parentTaskId: parent.id,
          startDate: "2026-12-21",
          title: "Too late",
        })
      );
      expect(error.code).toBe("BAD_REQUEST");
      expect(error.message).toContain("2026-12-10 to 2026-12-20");
      expect(await api.list({ parentTaskId: parent.id })).toEqual([]);
    });

    test("moving a subtask outside, or under a task without room, is refused", async () => {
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
      const errors = await Promise.all(
        [{ startDate: "2026-12-25" }, { parentTaskId: elsewhere.id }].map(
          (task) => failure(api.update({ id: subtask.id, scope: "this", task }))
        )
      );
      expect(errors.map(({ code }) => code)).toEqual([
        "BAD_REQUEST",
        "BAD_REQUEST",
      ]);
    });

    test("subtasks are one level deep", async () => {
      const api = await newUser();
      const parent = await api.create(project);
      const subtask = await api.create({
        parentTaskId: parent.id,
        title: "Outline",
      });
      const other = await api.create({ title: "Other" });

      const cases = [
        [
          api.create({ parentTaskId: subtask.id, title: "Nested" }),
          "A subtask can't have subtasks of its own.",
        ],
        [
          api.update({
            id: parent.id,
            scope: "this",
            task: { parentTaskId: other.id },
          }),
          "A task with subtasks can't become a subtask.",
        ],
        [
          api.update({
            id: other.id,
            scope: "this",
            task: { parentTaskId: other.id },
          }),
          "A task can't be its own subtask.",
        ],
      ] as const;
      await Promise.all(
        cases.map(async ([call, message]) => {
          const error = await failure(call);
          expect(error.code).toBe("BAD_REQUEST");
          expect(error.message).toBe(message);
        })
      );
    });

    test("a parent must be one of the user's tasks", async () => {
      const api = await newUser();
      const stranger = await newUser();
      const theirs = await stranger.create({ title: "Not yours" });
      const errors = await Promise.all(
        [theirs.id, "01900000-0000-7000-8000-000000000000"].map(
          (parentTaskId) =>
            failure(api.create({ parentTaskId, title: "Sneaky" }))
        )
      );
      for (const error of errors) {
        expect(error.code).toBe("BAD_REQUEST");
        expect(error.message).toBe("Parent task not found.");
      }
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
      ];
      for (const error of await Promise.all(refused.map(failure))) {
        expect(error.code).toBe("BAD_REQUEST");
        expect(error.message).toBe(
          "Repeating tasks can't have subtasks or be one."
        );
      }
      // Edits that replace or delete the series' rows can't make them
      // subtasks either.
      for (const error of await Promise.all(
        [{ ...daily, interval: 2 }, null].map((recurrence) =>
          failure(
            api.update({
              id: series.id,
              scope: "following",
              task: { parentTaskId: parent.id, recurrence },
            })
          )
        )
      )) {
        expect(error.message).toBe(
          "Repeating tasks can't have subtasks or be one."
        );
      }
      // The refused conversions left no occurrences behind.
      expect(
        (await api.list({})).filter((task) => task.seriesMasterId !== null)
      ).toHaveLength(3);
    });

    test("new dates that leave subtasks outside are refused, naming them", async () => {
      const api = await newUser();
      const parent = await api.create(project);
      const early = await api.create({
        parentTaskId: parent.id,
        startDate: "2026-12-11",
        title: "Early",
      });
      await api.create({
        parentTaskId: parent.id,
        startDate: "2026-12-16",
        title: "Late enough",
      });

      const error = await failure(
        api.update({
          id: parent.id,
          scope: "this",
          task: { startDate: "2026-12-15" },
        })
      );
      expect(error.code).toBe("SUBTASKS_OUTSIDE_PARENT");
      expect(error.data).toEqual({
        subtasks: [{ id: early.id, title: "Early" }],
      });
      const [unchanged] = await api.list({ query: project.title });
      expect(unchanged?.startDate).toBe("2026-12-10");
    });

    test("a parent with dated subtasks can't start after its due date", async () => {
      const api = await newUser();
      const parent = await api.create(project);
      await api.create({
        parentTaskId: parent.id,
        startDate: "2026-12-12",
        title: "Dated",
      });
      const error = await failure(
        api.update({
          id: parent.id,
          moveSubtasksInside: true,
          scope: "this",
          task: { dueDate: "2026-12-14", startDate: "2026-12-16" },
        })
      );
      expect(error.message).toBe(
        "A task with dated subtasks can't start after its due date."
      );
    });

    test("moveSubtasksInside moves them in the same update", async () => {
      const api = await newUser();
      const parent = await api.create(project);
      const early = await api.create({
        dueDate: "2026-12-12",
        parentTaskId: parent.id,
        startDate: "2026-12-11",
        title: "Early",
      });
      const call = await api.create({
        durationMinutes: 120,
        parentTaskId: parent.id,
        startDate: "2026-12-19",
        startTime: "23:00:00",
        title: "Call",
      });

      const changed = await api.update({
        id: parent.id,
        moveSubtasksInside: true,
        scope: "this",
        task: { dueDate: "2026-12-18", startDate: "2026-12-15" },
      });
      expect(changed).toHaveLength(3);
      expect(byId(changed, early.id)).toMatchObject({
        dueDate: "2026-12-15",
        startDate: "2026-12-15",
      });
      expect(byId(changed, call.id)).toMatchObject({
        durationMinutes: 120,
        startDate: "2026-12-17",
        startTime: "23:00:00",
      });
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
      const statuses = async () =>
        (await api.list({ parentTaskId: parent.id })).map(({ id, status }) => [
          id,
          status,
        ]);

      await api.update({
        id: parent.id,
        scope: "this",
        task: { status: "done" },
      });
      expect(await statuses()).toContainEqual([open.id, "todo"]);

      await api.update({
        id: parent.id,
        scope: "this",
        task: { status: "todo" },
      });
      const changed = await api.update({
        completeOpenSubtasks: true,
        id: parent.id,
        scope: "this",
        task: { status: "done" },
      });
      expect(changed.map(({ id }) => id).sort()).toEqual(
        [parent.id, open.id].sort()
      );
      expect(byId(changed, open.id).completedAt).not.toBeNull();
      expect(new Set((await statuses()).map(([, status]) => status))).toEqual(
        new Set(["done"])
      );
      expect(byId(await api.list({}), done.id).updatedAt).toBe(done.updatedAt);
    });

    test("completeOpenSubtasks alone finishes a done parent's open subtasks", async () => {
      const api = await newUser();
      const parent = await api.create({ ...project, status: "done" });
      const open = await api.create({
        parentTaskId: parent.id,
        title: "Open",
      });
      const changed = await api.update({
        completeOpenSubtasks: true,
        id: parent.id,
        scope: "this",
        task: {},
      });
      expect(byId(changed, open.id).status).toBe("done");
    });

    test("a parent finishing its subtasks and a subtask's own edit take turns", async () => {
      const api = await newUser();
      const parent = await api.create(project);
      const step = await api.create({ parentTaskId: parent.id, title: "Step" });
      // Sent together, as two devices or an agent's parallel calls can.
      await Promise.all([
        api.update({
          completeOpenSubtasks: true,
          id: parent.id,
          scope: "this",
          task: { status: "done" },
        }),
        api.update({ id: step.id, scope: "this", task: { status: "todo" } }),
      ]);
      const { completedAt, status } = byId(await api.list({}), step.id);
      expect(completedAt === null).toBe(status !== "done");
    });

    test("a subtask's status never changes its parent's", async () => {
      const api = await newUser();
      const parent = await api.create(project);
      const only = await api.create({
        parentTaskId: parent.id,
        title: "Only step",
      });
      const setStatus = async (status: "done" | "todo") =>
        (
          await api.update({ id: only.id, scope: "this", task: { status } })
        ).map(({ id }) => id);
      expect(await setStatus("done")).toEqual([only.id]);
      expect(await setStatus("todo")).toEqual([only.id]);
      expect(byId(await api.list({}), parent.id).status).toBe("todo");
    });

    test("a subtask can become a task of its own", async () => {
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
      expect(detached).toMatchObject({
        parentTaskId: null,
        startDate: "2027-06-01",
      });
    });

    describe("order", () => {
      /** The parent's subtask titles in their order. */
      async function order(
        api: Awaited<ReturnType<typeof newUser>>,
        parentTaskId: string
      ) {
        const subtasks = await api.list({ parentTaskId });
        return subtasks
          .toSorted((a, b) => a.subtaskPosition - b.subtaskPosition)
          .map(({ title }) => title);
      }

      test("a new subtask, or a task moved under a parent, goes last", async () => {
        const api = await newUser();
        const parent = await api.create(project);
        const first = await api.create({
          parentTaskId: parent.id,
          title: "Outline",
        });
        await api.create({ parentTaskId: parent.id, title: "Draft" });
        const loose = await api.create({ title: "Proofread" });
        await api.update({
          id: loose.id,
          scope: "this",
          task: { parentTaskId: parent.id },
        });
        // Back under it, the oldest subtask goes after the newer ones.
        await api.update({
          id: first.id,
          scope: "this",
          task: { parentTaskId: null },
        });
        await api.update({
          id: first.id,
          scope: "this",
          task: { parentTaskId: parent.id },
        });
        expect(await order(api, parent.id)).toEqual([
          "Draft",
          "Proofread",
          "Outline",
        ]);
      });

      test("reorderSubtasks puts the listed subtasks first, in that order", async () => {
        const api = await newUser();
        const parent = await api.create(project);
        const [outline, draft, proofread] = await Promise.all(
          ["Outline", "Draft", "Proofread"].map((title) =>
            api.create({ parentTaskId: parent.id, title })
          )
        );
        if (!(outline && draft && proofread)) {
          return expect.unreachable();
        }
        // Created at once, each still gets a place of its own.
        expect(
          new Set([outline, draft, proofread].map((t) => t.subtaskPosition))
            .size
        ).toBe(3);
        const reordered = await api.reorderSubtasks({
          parentTaskId: parent.id,
          subtaskIds: [proofread.id, outline.id, draft.id],
        });
        expect(reordered.map(({ title }) => title)).toEqual([
          "Proofread",
          "Outline",
          "Draft",
        ]);
        // Reordering isn't an edit: each keeps its update time, which
        // orders the Inbox.
        const updatedAt = (tasks: { id: string; updatedAt: string }[]) =>
          tasks.map(({ id, updatedAt: at }) => [id, at]).sort();
        expect(updatedAt(reordered)).toEqual(
          updatedAt([outline, draft, proofread])
        );
        // Left out, Outline keeps its place after the ones listed.
        await api.reorderSubtasks({
          parentTaskId: parent.id,
          subtaskIds: [draft.id, proofread.id],
        });
        expect(await order(api, parent.id)).toEqual([
          "Draft",
          "Proofread",
          "Outline",
        ]);
      });

      test("reorderSubtasks refuses a task that isn't one of the parent's subtasks", async () => {
        const api = await newUser();
        const parent = await api.create(project);
        await api.create({ parentTaskId: parent.id, title: "Outline" });
        const other = await api.create({ title: "Other" });
        const error = await failure(
          api.reorderSubtasks({
            parentTaskId: parent.id,
            subtaskIds: [other.id],
          })
        );
        expect(error.code).toBe("BAD_REQUEST");
        expect(error.message).toBe(
          "Only the task's own subtasks can be reordered."
        );
        const stranger = await newUser();
        const missing = await failure(
          stranger.reorderSubtasks({
            parentTaskId: parent.id,
            subtaskIds: [],
          })
        );
        expect(missing.message).toBe("Parent task not found.");
      });
    });

    test("deleting a parent deletes its subtasks", async () => {
      const api = await newUser();
      const parent = await api.create(project);
      await api.create({ parentTaskId: parent.id, title: "Step" });
      const kept = await api.create({ title: "Unrelated" });
      await api.delete(parent.id);
      expect((await api.list({})).map(({ id }) => id)).toEqual([kept.id]);
    });

    test("a subtask moved away while its old parent is deleted isn't lost", async () => {
      const api = await newUser();
      const [from, to] = await Promise.all([
        api.create(project),
        api.create(project),
      ]);
      if (!(from && to)) {
        return expect.unreachable();
      }
      const step = await api.create({ parentTaskId: from.id, title: "Step" });
      // Sent together, as an agent's parallel calls can.
      const [moved, deleted] = await Promise.allSettled([
        api.update({
          id: step.id,
          scope: "this",
          task: { parentTaskId: to.id },
        }),
        api.delete(from.id),
      ]);
      expect(deleted.status).toBe("fulfilled");
      const left = await api.list({ parentTaskId: to.id });
      // Moved first, it survives; deleted with its old parent first, the
      // move says it's gone instead of succeeding.
      if (moved.status === "fulfilled") {
        expect(left).toHaveLength(1);
      } else {
        expect(moved.reason).toMatchObject({ code: "NOT_FOUND" });
        expect(left).toHaveLength(0);
      }
    });
  });
});
