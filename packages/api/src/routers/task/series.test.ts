import { describe, expect, test } from "bun:test";
import { tagTable } from "@kompose/db/schema/tag";
import { taskTable } from "@kompose/db/schema/task";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { createTestUser } from "../user-fixture.test";

async function fixture() {
  const { db, id: owner, appRuntime } = await createTestUser();
  const { createSeries, changeOccurrence } = await import("./series");
  const tagId = uuidv7();
  await db
    .insert(tagTable)
    .values({ id: tagId, userId: owner, name: "Home", icon: "Tag" });
  const create = (
    overrides: Partial<Parameters<typeof createSeries>[1]> = {}
  ) =>
    appRuntime.runPromise(
      createSeries(owner, {
        title: "Walk",
        startDate: "2027-01-01",
        dueDate: "2027-01-03",
        tagIds: [tagId],
        recurrence: { freq: "DAILY", interval: 1, count: 4 },
        ...overrides,
      })
    );
  type Edit = Parameters<typeof changeOccurrence>[1];
  const change = (id: string, scope: Edit["scope"], patch: Edit["change"]) =>
    appRuntime.runPromise(
      changeOccurrence(owner, { id, scope, change: patch })
    );
  const read = async (id: string) =>
    (
      await db.query.taskTable.findMany({
        where: { userId: owner, OR: [{ id }, { seriesId: id }] },
        with: { tags: true },
        orderBy: { originalDate: "asc" },
      })
    ).map((row) => ({
      ...row,
      startDate: row.startDate?.toString(),
      dueDate: row.dueDate?.toString(),
      originalDate: row.originalDate?.toString() ?? null,
      completedAt: row.completedAt?.toString(),
    }));
  return { change, create, db, read, tagId };
}

describe.skipIf(!process.env.DATABASE_URL)(
  "recurring tasks in Postgres",
  () => {
    test("skipping the first task leaves the rule intact and a later edit has its own snapshot", async () => {
      const { create, change, read, tagId } = await fixture();
      const { seriesId, id } = await create();
      expect(await read(seriesId)).toHaveLength(1);
      await change(id, "this", null);
      const second = `${seriesId}@2027-01-02`;
      await change(second, "this", { startDate: "2027-02-01" });
      const rows = await read(seriesId);
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatchObject({
        skipped: true,
        originalDate: "2027-01-01",
      });
      expect(rows[1]).toMatchObject({
        originalDate: "2027-01-02",
        startDate: "2027-02-01",
        dueDate: "2027-01-04",
        tags: [{ id: tagId }],
      });
      expect(rows[2]?.recurrence).toEqual({
        freq: "DAILY",
        interval: 1,
        count: 4,
      });
    });

    test("concurrent completion and retagging merge into one snapshot", async () => {
      const { create, change, read, tagId } = await fixture();
      const { id, seriesId } = await create();
      await Promise.all([
        change(id, "this", { status: "done" }),
        change(id, "this", { tagIds: [] }),
      ]);
      const rows = await read(seriesId);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({ status: "done", tags: [] });
      expect(rows[0]?.completedAt).toBeTruthy();
      expect(rows[1]).toMatchObject({ status: "todo", tags: [{ id: tagId }] });
    });

    test("rejects bare, foreign, skipped and out-of-rule references", async () => {
      const { create, change } = await fixture();
      const other = await fixture();
      const { id, seriesId } = await create();
      const missing = (ref: string, edit = change) =>
        expect(edit(ref, "this", { title: "Wrong" })).rejects.toMatchObject({
          _tag: "TaskNotFoundError",
        });
      await missing(seriesId);
      await missing(id, other.change);
      await missing(`${seriesId}@2027-01-05`);
      await change(id, "this", null);
      await missing(id);
    });

    test("an occurrence cannot lose its date while it still belongs to a series", async () => {
      const { create, change, read } = await fixture();
      const { id, seriesId } = await create({ dueDate: null });
      await expect(
        change(id, "this", { startDate: null })
      ).rejects.toMatchObject({ _tag: "InvalidTaskError" });
      expect(await read(seriesId)).toHaveLength(1);
    });

    test("a rejected tag rolls back the edit and Postgres forbids cross-owner exceptions", async () => {
      const { create, read, change, db } = await fixture();
      const { id, seriesId } = await create();
      await expect(
        change(id, "this", { title: "Wrong", tagIds: [uuidv7()] })
      ).rejects.toMatchObject({ _tag: "InvalidTaskError" });
      expect(await read(seriesId)).toHaveLength(1);
      await expect(
        db
          .insert(taskTable)
          .values({
            id: uuidv7(),
            userId: (await createTestUser()).id,
            title: "Foreign",
            seriesId,
            originalDate: Temporal.PlainDate.from("2027-01-01"),
          })
          .execute()
      ).rejects.toThrow();
    });
  }
);
