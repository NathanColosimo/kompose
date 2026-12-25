import { describe, expect, test } from "bun:test";
import { tagTable } from "@kompose/db/schema/tag";
import { uuidv7 } from "uuidv7";
import { newUser } from "./user-fixture.test";

const daily = { count: 5, freq: "DAILY" as const, interval: 1 };

/** A daily task from Dec 14 to 18, due the same day. */
async function newSeries() {
  const api = await newUser();
  await api.create({
    description: "Bring shoes",
    dueDate: "2026-12-14",
    recurrence: daily,
    startDate: "2026-12-14",
    startTime: "09:00",
    title: "Gym",
  });
  return {
    byDay: async () =>
      (await api.list({}))
        .map((task) => `${task.startDate} ${task.title} ${task.status}`)
        .sort(),
    db: api.db,
    get: api.get,
    list: () => api.list({}),
    on: async (day: string) =>
      (await api.list({})).find((task) => String(task.startDate) === day)?.id ??
      expect.unreachable(),
    update: api.update,
  };
}

// Run with a migrated scratch DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)("repeating tasks", () => {
  test("a new pattern keeps the days changed on their own, with one task a day", async () => {
    const { byDay, get, on, update } = await newSeries();
    const first = await on("2026-12-14");
    const edited = await on("2026-12-15");
    const later = await on("2026-12-17");
    await update({ id: edited, scope: "this", task: { status: "done" } });
    const { completedAt } = await get({ id: edited });
    // The editors send the pattern with every edit.
    await update({
      id: later,
      scope: "this",
      task: { recurrence: daily, title: "Swim" },
    });

    await update({
      id: edited,
      scope: "following",
      task: {
        description: null,
        dueDate: null,
        recurrence: { ...daily, interval: 2 },
        startTime: null,
        title: "Gym legs",
      },
    });
    expect(await byDay()).toEqual([
      "2026-12-14 Gym todo",
      "2026-12-15 Gym legs done",
      "2026-12-17 Swim todo",
      "2026-12-19 Gym legs todo",
      "2026-12-21 Gym legs todo",
      "2026-12-23 Gym legs todo",
    ]);
    expect(await get({ id: first })).toMatchObject({
      recurrence: daily,
      seriesMasterId: first,
    });
    expect(await get({ id: later })).toMatchObject({
      recurrence: null,
      seriesMasterId: edited,
    });
    expect(await get({ id: await on("2026-12-19") })).toMatchObject({
      completedAt: null,
      description: null,
      dueDate: null,
      startTime: null,
    });

    await update({
      id: edited,
      scope: "following",
      task: { recurrence: { ...daily, count: 3 } },
    });
    expect(await byDay()).toEqual([
      "2026-12-14 Gym todo",
      "2026-12-15 Gym legs done",
      "2026-12-16 Gym legs todo",
      "2026-12-17 Swim todo",
    ]);
    expect(String((await get({ id: edited })).completedAt)).toBe(
      String(completedAt)
    );
  });

  test("a new pattern keeps the edited task beside one moved onto its day", async () => {
    const { byDay, on, update } = await newSeries();
    const edited = await on("2026-12-17");
    await update({
      id: await on("2026-12-16"),
      scope: "this",
      task: { startDate: "2026-12-17", title: "Moved" },
    });
    await update({
      id: edited,
      scope: "following",
      task: { recurrence: { ...daily, count: 2, interval: 2 } },
    });
    expect(await byDay()).toEqual([
      "2026-12-14 Gym todo",
      "2026-12-15 Gym todo",
      "2026-12-17 Gym todo",
      "2026-12-17 Moved todo",
      "2026-12-19 Gym todo",
    ]);
  });

  test("a day marked done as its pattern changes stays, and so on the next change", async () => {
    const { byDay, list, on, update } = await newSeries();
    const wednesday = await on("2026-12-16");
    const weekly = { count: 2, freq: "WEEKLY" as const, interval: 1 };
    await update({
      id: wednesday,
      scope: "following",
      task: { recurrence: { ...weekly, byDay: ["MO"] }, status: "done" },
    });
    expect(await byDay()).toEqual([
      "2026-12-14 Gym todo",
      "2026-12-15 Gym todo",
      "2026-12-16 Gym done",
      "2026-12-21 Gym todo",
      "2026-12-28 Gym todo",
    ]);
    const completed = (await list()).filter((task) => task.completedAt);
    expect(completed.map((task) => task.id)).toEqual([wednesday]);

    await update({
      id: wednesday,
      scope: "following",
      task: { recurrence: { ...weekly, byDay: ["FR"] } },
    });
    expect(await byDay()).toEqual([
      "2026-12-14 Gym todo",
      "2026-12-15 Gym todo",
      "2026-12-16 Gym done",
      "2026-12-18 Gym todo",
      "2026-12-25 Gym todo",
    ]);
  });

  test("an untouched day moves to the first free day of a pattern without it", async () => {
    const { byDay, get, on, update } = await newSeries();
    const edited = await on("2026-12-15");
    await update({
      id: await on("2026-12-17"),
      scope: "this",
      task: { status: "done" },
    });
    await update({
      id: edited,
      scope: "following",
      task: {
        dueDate: "2026-12-16",
        recurrence: { byDay: ["TH"], count: 2, freq: "WEEKLY", interval: 1 },
      },
    });
    expect(await byDay()).toEqual([
      "2026-12-14 Gym todo",
      "2026-12-17 Gym done",
      "2026-12-24 Gym todo",
    ]);
    expect(String((await get({ id: edited })).dueDate)).toBe("2026-12-25");
  });

  test("days that were only tagged make way for a new pattern", async () => {
    const { byDay, db, list, on, update } = await newSeries();
    const days = await list();
    const { userId } = days[0] ?? expect.unreachable();
    const tag = { icon: "Tag", id: uuidv7(), name: "Fitness", userId };
    await db.insert(tagTable).values(tag);
    // Tagging selected tasks on the phone sends one save for each.
    await Promise.all(
      days.map(({ id }) =>
        update({ id, scope: "this", task: { tagIds: [tag.id] } })
      )
    );
    await update({
      id: await on("2026-12-14"),
      scope: "following",
      task: {
        recurrence: { byDay: ["MO"], count: 2, freq: "WEEKLY", interval: 1 },
      },
    });
    expect(await byDay()).toEqual([
      "2026-12-14 Gym todo",
      "2026-12-21 Gym todo",
    ]);
  });

  test("turning the repeat off keeps the edited task and the days changed on their own", async () => {
    const { byDay, get, on, update } = await newSeries();
    const first = await on("2026-12-14");
    const later = await on("2026-12-17");
    await update({ id: later, scope: "this", task: { status: "done" } });
    await update({
      id: first,
      scope: "following",
      task: { recurrence: null },
    });
    expect(await byDay()).toEqual([
      "2026-12-14 Gym todo",
      "2026-12-17 Gym done",
    ]);
    expect((await get({ id: first })).seriesMasterId).toBeNull();
    expect((await get({ id: later })).seriesMasterId).toBeNull();
  });
});
