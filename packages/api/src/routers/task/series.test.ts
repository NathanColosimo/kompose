import { describe, expect, test } from "bun:test";
import { tagTable } from "@kompose/db/schema/tag";
import { taskTable } from "@kompose/db/schema/task";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { createTestUser } from "../user-fixture.test";
import { taskReference } from "./task-reference";

function seriesOf(id: string | null) {
  const ref = taskReference.parse(id);
  if ("id" in ref) {
    throw new Error("Expected an occurrence");
  }
  return ref.seriesId;
}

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

    test("a split counts skipped slots, updates only supplied fields and keeps completion dates", async () => {
      const { create, change, read, tagId } = await fixture();
      const { id, seriesId } = await create();
      const second = `${seriesId}@2027-01-02`;
      const third = `${seriesId}@2027-01-03`;

      await change(id, "this", null);
      await change(third, "this", {
        status: "done",
        durationMinutes: 75,
        tagIds: [],
      });
      const doneAt = (await read(seriesId))[1]?.completedAt;
      expect(doneAt).toBeTruthy();
      const replacement = await change(second, "following", {
        title: "Run",
        status: "done",
      });
      const old = await read(seriesId);
      expect(old).toHaveLength(2);
      expect(old[1]?.recurrence?.until).toBe("2027-01-01");
      const rows = await read(seriesOf(replacement));
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatchObject({
        title: "Run",
        status: "done",
        tags: [{ id: tagId }],
      });
      expect(rows[1]).toMatchObject({
        title: "Run",
        status: "done",
        durationMinutes: 75,
        tags: [],
      });
      expect(rows[1]?.completedAt).toBe(doneAt);
      expect(rows[2]).toMatchObject({
        status: "todo",
        recurrence: { count: 3 },
        dueDate: "2027-01-04",
      });
      await expect(
        change(second, "this", { title: "Old" })
      ).rejects.toMatchObject({ _tag: "TaskNotFoundError" });
    });

    test("a new pattern detaches completed work and drops skips that no longer have a slot", async () => {
      const { create, change, read, tagId } = await fixture();
      const { id, seriesId } = await create();
      const second = `${seriesId}@2027-01-02`;
      const fourth = `${seriesId}@2027-01-04`;
      await change(second, "this", { status: "done" });
      await change(fourth, "this", null);
      const completed = (await read(seriesId))[0];
      const next = await change(id, "following", {
        pattern: { freq: "DAILY", interval: 2 },
      });
      expect(await read(seriesId)).toHaveLength(0);
      expect(await read(seriesOf(next))).toHaveLength(1);
      expect(await read(String(completed?.id))).toMatchObject([
        {
          status: "done",
          completedAt: completed?.completedAt,
          seriesId: null,
          originalDate: null,
          tags: [{ id: tagId }],
        },
      ]);
    });

    test("deleting following uses the original day even if a move crossed the cut", async () => {
      const { create, change, read } = await fixture();
      const { id, seriesId } = await create();
      await change(id, "this", { startDate: "2027-01-10" });
      await change(`${seriesId}@2027-01-04`, "this", {
        startDate: "2026-12-31",
      });
      await change(`${seriesId}@2027-01-03`, "following", null);
      expect(await read(seriesId)).toMatchObject([
        { startDate: "2027-01-10" },
        { recurrence: { until: "2027-01-02" } },
      ]);
    });

    test.each([null, { status: "done" as const }])(
      "moving onto %j reserves the first slot and keeps displaced work",
      async (edit) => {
        const { create, change, read } = await fixture();
        const { id, seriesId } = await create();
        await change(`${seriesId}@2027-01-02`, "this", edit);
        const displaced = (await read(seriesId))[0];
        const moved = await change(id, "following", {
          startDate: "2027-01-02",
        });
        expect(moved).toEndWith("@2027-01-02");
        expect(await read(seriesOf(moved))).toHaveLength(1);
        expect(await read(String(displaced?.id))).toMatchObject(
          edit ? [{ status: "done", seriesId: null }] : []
        );
      }
    );

    test.each([null, { status: "done" as const }])(
      "a pattern change preserves %j on the first matching date",
      async (edit) => {
        const { create, change, read } = await fixture();
        const { id, seriesId } = await create();
        await change(`${seriesId}@2027-01-04`, "this", edit);
        const [monday] = await read(seriesId);
        const result = await change(id, "following", {
          pattern: { freq: "WEEKLY", interval: 1, byDay: ["MO"] },
        });
        const [carried] = await read(String(monday?.id));
        expect(carried?.seriesId).toBeTruthy();
        expect(carried?.seriesId).not.toBe(seriesId);
        expect(carried).toMatchObject({
          originalDate: "2027-01-04",
          skipped: !edit,
          status: edit?.status ?? "todo",
        });
        expect(result).toBeNull();
      }
    );

    test("a past series begins on its first slot and keeps history when the pattern changes", async () => {
      const { create, change, read } = await fixture();
      const { id, seriesId } = await create({
        startDate: "2020-01-01",
        dueDate: null,
        status: "done",
        recurrence: { freq: "DAILY", interval: 1, count: 5 },
      });
      expect(id).toEndWith("@2020-01-01");
      const next = await change(`${seriesId}@2020-01-03`, "following", {
        pattern: { freq: "DAILY", interval: 2 },
      });
      expect(await read(seriesId)).toMatchObject([
        { status: "done", originalDate: "2020-01-01" },
        { recurrence: { until: "2020-01-02" } },
      ]);
      expect(await read(seriesOf(next))).toMatchObject([
        { recurrence: { count: 3, interval: 2 } },
      ]);
    });

    test("a pattern that excludes the selection still applies the edit to that task", async () => {
      const { create, change, read } = await fixture();
      const { id } = await create();
      await change(id, "this", { title: "Friday" });
      const single = await change(id, "following", {
        pattern: { freq: "WEEKLY", interval: 1, byDay: ["MO"] },
        status: "done",
        tagIds: [],
      });
      const [task] = await read(String(single));
      expect(task).toMatchObject({
        title: "Friday",
        status: "done",
        seriesId: null,
        tags: [],
      });
      expect(task?.completedAt).toBeTruthy();
    });

    test("a new deadline uses the selected task's actual start to set the offset", async () => {
      const { create, change, read } = await fixture();
      const { id, seriesId } = await create();
      await change(id, "this", { startDate: "2027-01-04" });
      await change(`${seriesId}@2027-01-02`, "this", { title: "Two" });
      const next = await change(id, "following", {
        dueDate: "2027-01-05",
        end: { until: "2027-02-01" },
        tagIds: [],
      });
      expect(await read(seriesOf(next))).toMatchObject([
        { dueDate: "2027-01-05" },
        { dueDate: "2027-01-03", tags: [] },
        { dueDate: "2027-01-02", recurrence: { until: "2027-02-01" } },
      ]);
    });

    test("a saved change to the selected task follows it onto its new weekday", async () => {
      const { create, change, read } = await fixture();
      const { id } = await create({
        recurrence: { freq: "WEEKLY", interval: 1, byDay: ["FR"], count: 3 },
      });
      await change(id, "this", { durationMinutes: 60, status: "done" });
      const moved = await change(id, "following", {
        startDate: "2027-01-02",
        title: "Lift",
      });
      expect(await read(seriesOf(moved))).toMatchObject([
        {
          status: "done",
          originalDate: "2027-01-02",
          startDate: "2027-01-02",
          title: "Lift",
          durationMinutes: 60,
        },
        { status: "todo", durationMinutes: 30 },
      ]);
    });

    test("stopping a series keeps the selected task and removes future skips", async () => {
      const { create, change, read, tagId } = await fixture();
      const { id, seriesId } = await create();
      await change(`${seriesId}@2027-01-02`, "this", null);
      const single = await change(id, "following", {
        pattern: null,
        title: "Hike",
      });
      expect(await read(seriesId)).toHaveLength(0);
      expect(await read(String(single))).toMatchObject([
        {
          title: "Hike",
          seriesId: null,
          originalDate: null,
          tags: [{ id: tagId }],
        },
      ]);
    });

    test("splitting on a short February keeps leap years on the 29th", async () => {
      const { create, change } = await fixture();
      const { seriesId } = await create({
        startDate: "2024-02-29",
        dueDate: null,
        recurrence: { freq: "YEARLY", interval: 1 },
      });
      const next = await change(`${seriesId}@2025-02-28`, "following", {
        title: "Birthday",
      });
      const biennial = await change(
        `${seriesOf(next)}@2026-02-28`,
        "following",
        { pattern: { freq: "YEARLY", interval: 2 } }
      );
      const id = `${seriesOf(biennial)}@2028-02-29`;
      expect(await change(id, "this", { status: "done" })).toBe(id);
    });
  }
);
