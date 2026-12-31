import { describe, expect, test } from "bun:test";
import { newUser } from "./user-fixture.test";

const done = (text: string) => ({ done: true, text });
const open = (text: string) => ({ done: false, text });
const daily = {
  recurrence: { count: 3, freq: "DAILY" as const, interval: 1 },
  startDate: "2026-12-14",
};

// Run with a migrated scratch DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)("checklists", () => {
  /** Each occurrence's checklist, earliest first. */
  const byDay = async (api: Awaited<ReturnType<typeof newUser>>) =>
    (await api.search({}))
      .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)))
      .map((task) => task.checklist);

  test("text search finds a checklist item by its own text only", async () => {
    const api = await newUser();
    await api.create({
      checklist: [open("Oat milk"), done('A 6" pan, 50% off')],
      title: "Groceries",
    });
    await api.create({
      checklist: [open("Tent"), open('A 6" pan, 50x')],
      title: "Pack",
    });
    const titles = async (query: string) =>
      (await api.search({ query })).map((task) => task.title);

    expect(await titles("OAT")).toEqual(["Groceries"]);
    expect(await titles('6" pan, 50%')).toEqual(["Groceries"]);
    // Names and values of the stored JSON, and text over two items.
    expect(await titles("done")).toEqual([]);
    expect(await titles("true")).toEqual([]);
    expect(await titles("milk A")).toEqual([]);
  });

  test("a task made to repeat starts its other occurrences unticked", async () => {
    const api = await newUser();
    await api.create({
      ...daily,
      checklist: [done("Stretch"), open("Shower")],
      title: "Morning",
    });
    const fresh = [open("Stretch"), open("Shower")];
    expect(await byDay(api)).toEqual([
      [done("Stretch"), open("Shower")],
      fresh,
      fresh,
    ]);

    const other = await newUser();
    const task = await other.create({
      checklist: [done("Stretch"), open("Shower")],
      title: "Morning",
    });
    await other.update({ id: task.id, scope: "this", task: daily });
    expect(await byDay(other)).toEqual([
      [done("Stretch"), open("Shower")],
      fresh,
      fresh,
    ]);
  });

  test("this and following gives later occurrences the items unticked, and keeps this one's ticks", async () => {
    const api = await newUser();
    const first = await api.create({
      ...daily,
      checklist: [open("Stretch")],
      title: "Morning",
    });
    const items = [done("Stretch"), open("Shower")];
    const fresh = [open("Stretch"), open("Shower")];
    await api.update({
      id: first.id,
      scope: "following",
      task: { checklist: items },
    });
    expect(await byDay(api)).toEqual([items, fresh, fresh]);

    // A new pattern replaces the rows.
    await api.update({
      id: first.id,
      scope: "following",
      task: { recurrence: { ...daily.recurrence, count: 2, interval: 2 } },
    });
    expect(await byDay(api)).toEqual([items, fresh]);
  });

  test("an edit that leaves the items alone keeps each occurrence's own list", async () => {
    const api = await newUser();
    const first = await api.create({
      ...daily,
      checklist: [open("Stretch")],
      title: "Morning",
    });
    const [, second] = (await api.search({})).sort((a, b) =>
      String(a.startDate).localeCompare(String(b.startDate))
    );
    await api.update({
      id: second?.id ?? expect.unreachable(),
      scope: "this",
      task: { checklist: [done("Stretch"), open("Shower")] },
    });
    // An app that hasn't updated sends every field, changed or not.
    await api.update({
      id: first.id,
      scope: "following",
      task: { checklist: first.checklist, title: "Morning routine" },
    });
    expect(await byDay(api)).toEqual([
      [open("Stretch")],
      [done("Stretch"), open("Shower")],
      [open("Stretch")],
    ]);
  });
});
