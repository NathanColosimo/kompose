import { describe, expect, mock, test } from "bun:test";
import assert from "node:assert/strict";
import { tagTable } from "@kompose/db/schema/tag";
import { call } from "@orpc/server";
import { uuidv7 } from "uuidv7";
import { createTestUser } from "../user-fixture.test";

mock.module("@kompose/redis", () => ({
  redis: {
    eval: () => Promise.resolve([1, 60_000]),
    publish: () => Promise.resolve(1),
  },
  createSubscriber: () => {
    throw new Error("Unexpected subscription");
  },
}));

const daily = { freq: "DAILY", interval: 1 } as const;
const startDate = "2020-01-01";

async function fixture() {
  const { context, db, id: userId } = await createTestUser();
  const { taskRouter: tasks } = await import("./router");
  const options = { context };
  return { options, tasks, db, userId };
}

describe.skipIf(!process.env.DATABASE_URL)(
  "occurrences through the task API",
  () => {
    test("one template reaches occurrence 53 and a move keeps its id across reads and searches", async () => {
      const { options, tasks } = await fixture();
      const created = await call(
        tasks.create,
        { title: "Walk", startDate, recurrence: daily },
        options
      );
      expect(created).toHaveLength(1);
      const [first] = created;
      assert(first?.seriesId);
      expect(first.id).toBe(`${first.seriesId}@${startDate}`);
      const snapshot = await call(tasks.snapshot, {}, options);
      expect(snapshot.standalone).toEqual([]);
      expect(snapshot.series).toHaveLength(1);
      expect(snapshot.series[0]?.exceptions).toEqual([]);
      const params = { startDateMin: "2020-02-22", startDateMax: "2020-02-22" };
      const [later] = await call(tasks.list, { params }, options);
      assert(later);
      const id = later.id;
      expect(id).toBe(`${first.seriesId}@2020-02-22`);
      await call(
        tasks.update,
        { id, scope: "this", task: { title: "Hike", startDate: "2020-03-01" } },
        options
      );
      expect(await call(tasks.list, { params }, options)).toEqual([]);
      expect(
        (await call(tasks.list, { params: { query: "hike" } }, options)).map(
          (t) => t.id
        )
      ).toEqual([id]);
      expect(await call(tasks.list, {}, options)).toHaveLength(2);
      expect(await call(tasks.get, { id }, options)).toMatchObject({
        id,
        title: "Hike",
        recurrence: daily,
      });
      await call(tasks.delete, { id, scope: "this" }, options);
      await expect(call(tasks.get, { id }, options)).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(
        call(tasks.delete, { id: first.seriesId, scope: "following" }, options)
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
    test("a completed standalone keeps its timestamp and tags when made repeating, and its bare ID expires", async () => {
      const { db, userId, tasks, options } = await fixture();
      const tagId = uuidv7();
      await db
        .insert(tagTable)
        .values({ userId, id: tagId, name: "Home", icon: "Tag" });
      const [before] = await call(
        tasks.create,
        {
          title: "Prep",
          startDate,
          dueDate: "2020-01-03",
          tagIds: [tagId],
          status: "done",
        },
        options
      );
      assert(before?.completedAt);
      const id = before.id;
      const [after] = await call(
        tasks.update,
        { id, scope: "this", task: { recurrence: daily } },
        options
      );
      expect(after?.completedAt).toEqual(before?.completedAt);
      expect(after?.tags[0]?.id).toBe(tagId);
      await expect(
        call(
          tasks.update,
          { id, scope: "this", task: { title: "stale" } },
          options
        )
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      const params = { dueDateMin: "2020-02-24", tagIds: [tagId], limit: 1 };
      expect((await call(tasks.list, { params }, options))[0]?.id).toBe(
        `${after?.seriesId}@2020-02-22`
      );
    });
    test.each(["todo", "done"] as const)(
      "following sets %s on the selection and preserves later completions",
      async (status) => {
        const { tasks, options } = await fixture();
        const [first] = await call(
          tasks.create,
          {
            title: "Walk",
            startDate,
            status: status === "todo" ? "done" : "todo",
            recurrence: { ...daily, count: 3 },
          },
          options
        );
        assert(first?.seriesId);
        const id = first.id;
        const [last] = await call(
          tasks.update,
          {
            id: `${first?.seriesId}@2020-01-03`,
            scope: "this",
            task: { status: "done" },
          },
          options
        );
        const [selected] = await call(
          tasks.update,
          {
            id,
            scope: "following",
            task: { status, title: "Run", pattern: daily },
          },
          options
        );
        const rows = await call(
          tasks.list,
          { params: { startDateMin: startDate } },
          options
        );
        expect(rows).toHaveLength(3);
        expect(rows.every((row) => row.title === "Run")).toBe(true);
        expect(selected?.status).toBe(status);
        expect(rows.find((t) => t.id.endsWith("01-02"))?.status).toBe("todo");
        expect(rows.find((t) => t.id.endsWith("01-03"))?.completedAt).toEqual(
          last?.completedAt
        );
      }
    );
  }
);
