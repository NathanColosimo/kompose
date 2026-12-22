import { expect, test } from "bun:test";
import { tagTable, taskTagTable } from "@kompose/db/schema/tag";
import { taskTable } from "@kompose/db/schema/task";
import { sql } from "drizzle-orm";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { createTestUser } from "../routers/user-fixture.test";

test.skipIf(!process.env.DATABASE_URL)(
  "conversion preserves completion and tag edits and rolls back unapproved gaps",
  async () => {
    const { db: pool, id: userId } = await createTestUser();
    const { convertTaskSeries } = await import("./convert");
    await pool.transaction(async (db) => {
      // The command owns the whole table. Never run it over other test users.
      await db.execute(
        sql`create temporary table task (like public.task including all) on commit drop`
      );
      await db.execute(
        sql`create temporary table task_tag (like public.task_tag including all) on commit drop`
      );
      const seriesMasterId = uuidv7();
      const orphan = uuidv7();
      const realStandalone = uuidv7();
      const missingParent = uuidv7();
      const tagId = uuidv7();
      const startDate = Temporal.PlainDate.from("2026-01-01");
      const now = Temporal.Now.zonedDateTimeISO("UTC");
      const completedAt = now.toInstant().round("millisecond");
      const base = { title: "Walk", userId, seriesMasterId, startDate };
      const second = uuidv7();
      await db.insert(taskTable).values([
        { id: realStandalone, userId, title: "Unrelated" },
        {
          ...base,
          id: seriesMasterId,
          recurrence: { freq: "DAILY", interval: 1, count: 3 },
          status: "done",
          isException: true,
          completedAt,
        },
        { ...base, id: second, startDate: startDate.add({ days: 1 }) },
        { ...base, id: uuidv7(), startDate: startDate.add({ days: 2 }) },
        { ...base, id: uuidv7(), seriesMasterId: orphan, title: "Orphan" },
        {
          ...base,
          id: missingParent,
          title: "Review me",
          seriesMasterId: null,
          recurrence: { freq: "DAILY", interval: 1 },
        },
      ]);
      await db
        .insert(tagTable)
        .values({ id: tagId, userId, name: "Home", icon: "Tag" });
      await db.insert(taskTagTable).values([
        { taskId: second, tagId },
        { taskId: missingParent, tagId },
      ]);
      const read = () =>
        db.query.taskTable.findMany({
          where: { userId },
          with: { tags: true },
          orderBy: { id: "asc" },
        });
      const before = await read();
      const apply = (ids: string[]) =>
        db.transaction((tx) => convertTaskSeries(tx, now, ids));
      await expect(apply([orphan])).rejects.toThrow("Review the audit");
      expect(await read()).toEqual(before);
      await db
        .transaction(async (tx) => {
          await convertTaskSeries(tx, now, [orphan, missingParent]);
          tx.rollback();
        })
        .catch((error) => expect(error.message).toContain("Rollback"));
      expect(await read()).toEqual(before);
      await apply([orphan, missingParent]);
      const rows = await read();
      const template = rows.find((row) => row.recurrence);
      expect(template).toMatchObject({ status: "todo", isException: false });
      expect(rows.filter((row) => row.seriesId === template?.id)).toHaveLength(
        2
      );
      const oldIds = new Set(before.map((task) => task.id));
      expect(
        rows.filter((row) => oldIds.has(row.id)).map((row) => row.id)
      ).toEqual([realStandalone]);
      expect(
        rows
          .find((row) => row.originalDate?.equals(startDate))
          ?.completedAt?.equals(completedAt)
      ).toBe(true);
      expect(
        rows.find((row) => row.originalDate?.equals(startDate.add({ days: 1 })))
          ?.tags[0]?.id
      ).toBe(tagId);
      expect(rows.find((row) => row.title === "Orphan")).toMatchObject({
        seriesMasterId: null,
        seriesId: null,
        recurrence: null,
      });
      expect(rows.find((row) => row.title === "Review me")).toMatchObject({
        recurrence: null,
        seriesId: null,
        tags: [{ id: tagId }],
        updatedAt: before.find((row) => row.id === missingParent)?.updatedAt,
      });
      await expect(apply([])).rejects.toThrow("already exist");
    });
  }
);
