import { describe, expect, test } from "bun:test";
import { tagTable } from "@kompose/db/schema/tag";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import type { TaskChanges } from "./contract";
import { repeatingTasks } from "./series";
import { newUser } from "./user-fixture.test";

const daily = { count: 5, freq: "DAILY" as const, interval: 1 };

const onDay =
  (api: Awaited<ReturnType<typeof newUser>>) => async (day: string) =>
    (await api.search({})).find((task) => String(task.startDate) === day)?.id ??
    expect.unreachable();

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
      (await api.search({}))
        .map((task) => `${task.startDate} ${task.title} ${task.status}`)
        .sort(),
    db: api.db,
    delete: api.delete,
    get: api.get,
    on: onDay(api),
    search: api.search,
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
    // An app that hasn't updated sends the pattern with every edit.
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
    expect((await get({ id: first })).recurrence).toEqual({
      freq: "DAILY",
      interval: 1,
      until: "2026-12-14",
    });
    expect((await get({ id: later })).recurrence).toEqual({
      ...daily,
      interval: 2,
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

  test("a day in the Inbox keeps its place in the repeat through a new pattern", async () => {
    const { byDay, on, update } = await newSeries();
    const waiting = await on("2026-12-16");
    await update({ id: waiting, scope: "this", task: { startDate: null } });
    await update({
      id: await on("2026-12-15"),
      scope: "following",
      task: { recurrence: { ...daily, count: 4 } },
    });
    await update({
      id: waiting,
      scope: "following",
      task: { recurrence: null },
    });
    expect(await byDay()).toEqual([
      "2026-12-14 Gym todo",
      "2026-12-15 Gym todo",
      "null Gym todo",
    ]);
  });

  test("a day marked done as its pattern changes stays, and so on the next change", async () => {
    const { byDay, on, search, update } = await newSeries();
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
    const completed = (await search({})).filter((task) => task.completedAt);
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
    await update({
      id: await on("2026-12-17"),
      scope: "this",
      task: { status: "done" },
    });
    await update({
      id: await on("2026-12-15"),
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
    const moved = await get({ id: await on("2026-12-24") });
    expect(String(moved.dueDate)).toBe("2026-12-25");
  });

  test("days that were only tagged make way for a new pattern", async () => {
    const { byDay, db, on, search, update } = await newSeries();
    const days = await search({});
    const { userId } = days[0] ?? expect.unreachable();
    const tag = { icon: "Tag", id: uuidv7(), name: "Fitness", userId };
    await db.insert(tagTable).values(tag);
    // Tagging selected tasks on the phone sends one save for each.
    await Promise.all(
      days.map(({ id }) =>
        update({ id, scope: "this", task: { tagIds: [tag.id] } })
      )
    );
    const tagged = await search({});
    expect(tagged.map(({ id }) => id).sort()).toEqual(
      days.map(({ id }) => id).sort()
    );
    for (const { tags } of tagged) {
      expect(tags.map(({ id }) => id)).toEqual([tag.id]);
    }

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

  test("a repeat without an end goes on, and a day keeps its ID once it's changed", async () => {
    const api = await newUser();
    const today = Temporal.Now.plainDateISO("UTC");
    const first = await api.create({
      recurrence: { freq: "DAILY", interval: 1 },
      startDate: today.subtract({ days: 100 }).toString(),
      title: "Read",
    });
    const day = today.add({ days: 40 });
    const listed = (await api.search({})).filter((task) =>
      task.startDate?.equals(day)
    );
    expect(listed).toHaveLength(1);
    const id = listed[0]?.id ?? expect.unreachable();
    expect(id).not.toBe(first.id);
    await api.update({ id, scope: "this", task: { status: "done" } });
    expect(
      (await api.search({}))
        .filter((task) => task.startDate?.equals(day))
        .map((task) => [task.id, task.status])
    ).toEqual([[id, "done"]]);

    // Any later day can be asked for.
    const far = today.add({ years: 5 }).toString();
    const [later] = await api.search({ startDateMax: far, startDateMin: far });
    expect((await api.get({ id: later?.id ?? "" })).title).toBe("Read");
    // Without dates, a search doesn't fill up with one task's days. The user's
    // own date can be the one before or after UTC's.
    const found = await api.search({ query: "read", status: ["todo"] });
    expect(found.map((task) => String(task.startDate))).toEqual(
      [-100, -1, 0, 1].map((days) => today.add({ days }).toString())
    );
  });

  test("the list and the days the apps add to it are what a read of those dates gives", async () => {
    const api = await newUser();
    const today = Temporal.Now.plainDateISO("UTC");
    const day = (offset: number) => today.add({ days: offset }).toString();
    const startDate = today.subtract({ years: 1 }).toString();
    await api.create({
      recurrence: { freq: "DAILY", interval: 1 },
      startDate,
      title: "Read",
    });
    const days = await api.search({
      startDateMin: startDate,
      startDateMax: day(300),
    });
    const on = (offset: number) =>
      days.find((task) => String(task.startDate) === day(offset))?.id ??
      expect.unreachable();
    await Promise.all(
      [10, 100, -100].flatMap((offset) => [
        api.update({ id: on(offset), scope: "this", task: { status: "done" } }),
        api.delete({ id: on(offset + 1), scope: "this" }),
        api.update({
          id: on(offset + 2),
          scope: "this",
          task: { startDate: day(offset + 3) },
        }),
      ])
    );
    await api.update({
      id: on(200),
      scope: "following",
      task: { title: "Read more" },
    });

    const first = today.subtract({ days: 300 });
    const last = today.add({ days: 500 });
    const { repeats, tasks } = await api.list();
    const read = await api.search({
      startDateMax: String(last),
      startDateMin: String(first),
    });
    const listed = new Set(tasks.map(({ id }) => id));
    const added = repeatingTasks(repeats, first, last).filter(
      ({ id }) => !listed.has(id)
    );
    expect(added.length).toBeGreaterThan(600);
    const inOrder = (all: typeof read) =>
      all
        .map(({ id, recurrence, startDate: date, status, title }) =>
          JSON.stringify([String(date), title, status, id, recurrence])
        )
        .sort();
    expect(
      inOrder(
        [...tasks, ...added].filter(
          ({ startDate: date }) =>
            String(date) >= String(first) && String(date) <= String(last)
        )
      )
    ).toEqual(inOrder(read));
  });

  test("deleting the first day or a later one leaves the rest of the series", async () => {
    const { byDay, delete: remove, get, on, update } = await newSeries();
    await remove({ id: await on("2026-12-14"), scope: "this" });
    const deleted = await on("2026-12-16");
    await remove({ id: deleted, scope: "this" });
    const left = ["2026-12-15", "2026-12-17", "2026-12-18"];
    expect(await byDay()).toEqual(left.map((day) => `${day} Gym todo`));
    await expect(get({ id: deleted })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    await update({
      id: await on("2026-12-15"),
      scope: "following",
      task: { recurrence: { ...daily, count: 3 }, title: "Swim" },
    });
    expect(await byDay()).toEqual([
      "2026-12-15 Swim todo",
      "2026-12-17 Swim todo",
    ]);
    await remove({ id: await on("2026-12-17"), scope: "following" });
    expect(await byDay()).toEqual(["2026-12-15 Swim todo"]);
  });

  test("this and following changes only what was edited, and status only on its own day", async () => {
    const { byDay, get, on, update } = await newSeries();
    const edited = await on("2026-12-15");
    const later = await on("2026-12-17");
    await update({
      id: later,
      scope: "this",
      task: { description: "Leg day", status: "done" },
    });
    const { completedAt } = await get({ id: later });
    const all = await get({ id: edited });
    // An app that hasn't updated sends every field, changed or not.
    await update({
      id: edited,
      scope: "following",
      task: {
        description: all.description,
        recurrence: all.recurrence,
        startTime: "10:00",
        status: "done",
        title: "Swim",
      },
    });
    expect(await byDay()).toEqual([
      "2026-12-14 Gym todo",
      "2026-12-15 Swim done",
      "2026-12-16 Swim todo",
      "2026-12-17 Swim done",
      "2026-12-18 Swim todo",
    ]);
    const kept = await get({ id: later });
    expect(kept.description).toBe("Leg day");
    expect(String(kept.startTime)).toBe("10:00:00");
    expect(String(kept.completedAt)).toBe(String(completedAt));

    // The days before the edit still know when the whole series ends.
    expect((await get({ id: await on("2026-12-14") })).recurrence).toEqual({
      freq: "DAILY",
      interval: 1,
      until: "2026-12-18",
    });

    await update({ id: edited, scope: "following", task: { status: "todo" } });
    expect((await byDay()).slice(1, 4)).toEqual([
      "2026-12-15 Swim todo",
      "2026-12-16 Swim todo",
      "2026-12-17 Swim done",
    ]);
  });

  test("an edit to this and following that can't be saved leaves every day as it was", async () => {
    const { byDay, on, update } = await newSeries();
    const before = await byDay();
    const id = await on("2026-12-15");
    const edit = (task: TaskChanges) =>
      update({ id, scope: "following", task });
    // No such day, and how a calendar file writes one.
    for (const until of ["2027-02-30", "20270131T235959Z"]) {
      // oxlint-disable-next-line no-await-in-loop -- Each on the same series
      await expect(
        edit({ recurrence: { freq: "DAILY", interval: 1, until } })
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        data: { issues: [{ path: ["task", "recurrence", "until"] }] },
      });
    }
    // Postgres refuses this title once the days it replaces are deleted.
    await expect(edit({ title: "Swim\0" })).rejects.toThrow();
    expect(await byDay()).toEqual(before);
  });

  test("moving this and following moves the pattern, and what changed on its own with it", async () => {
    const api = await newUser();
    await api.create({
      dueDate: "2026-12-15",
      recurrence: {
        // In another order than the days fall in.
        byDay: ["WE", "MO"],
        count: 5,
        freq: "WEEKLY",
        interval: 1,
      },
      startDate: "2026-12-14",
      title: "Run",
    });
    const byDay = async () =>
      (await api.search({}))
        .map((task) => `${task.startDate} ${task.dueDate} ${task.title}`)
        .sort();
    const on = onDay(api);
    await api.update({
      id: await on("2026-12-23"),
      scope: "this",
      task: { title: "Race" },
    });
    // A drag sends the start alone. The due date moves with it.
    await api.update({
      id: await on("2026-12-16"),
      scope: "following",
      task: { startDate: "2026-12-17" },
    });
    expect(await byDay()).toEqual([
      "2026-12-14 2026-12-15 Run",
      "2026-12-17 2026-12-18 Run",
      "2026-12-22 2026-12-23 Run",
      "2026-12-24 2026-12-25 Race",
      "2026-12-29 2026-12-30 Run",
    ]);
  });

  test("a done task made to repeat stays done when the pattern changes", async () => {
    const api = await newUser();
    const { id } = await api.create({ startDate: "2026-12-14", title: "Gym" });
    await api.update({ id, scope: "this", task: { status: "done" } });
    await api.update({ id, scope: "this", task: { recurrence: daily } });
    await api.update({
      id,
      scope: "following",
      task: { recurrence: { ...daily, count: 2, interval: 2 } },
    });
    expect(
      (await api.search({}))
        .map((task) => `${task.startDate} ${task.status}`)
        .sort()
    ).toEqual(["2026-12-14 done", "2026-12-16 todo"]);
  });

  test("a repeat on the 31st takes the last day of a shorter month", async () => {
    const api = await newUser();
    await api.create({
      recurrence: { byMonthDay: 31, count: 4, freq: "MONTHLY", interval: 1 },
      startDate: "2027-01-31",
      title: "Rent",
    });
    expect(
      (await api.search({})).map((task) => String(task.startDate)).sort()
    ).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });

  test("a repeating task sent again is made once, with all its days", async () => {
    const api = await newUser();
    const task = { id: uuidv7(), startDate: "2026-12-14", title: "Gym" };
    // As if the server had stopped before making it repeat.
    await api.create(task);
    const first = await api.create({ ...task, recurrence: daily });
    expect(await api.create({ ...task, recurrence: daily })).toEqual(first);
    expect(await api.search({})).toHaveLength(5);
  });

  test("a repeat needs a start date and at least one day", async () => {
    const api = await newUser();
    await expect(
      api.create({ recurrence: daily, title: "Gym" })
    ).rejects.toThrow("A repeating task needs a start date.");
    const task = await api.create({ startDate: "2026-12-14", title: "Gym" });
    await expect(
      api.update({
        id: task.id,
        scope: "this",
        task: {
          recurrence: { freq: "DAILY", interval: 1, until: "2026-12-01" },
        },
      })
    ).rejects.toThrow("This repeat ends before it starts.");
  });
});
