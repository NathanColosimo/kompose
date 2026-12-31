import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { keepUnchanged } from "./keep-unchanged";

const sleep = (endAt: string) => ({
  date: Temporal.PlainDate.from("2026-12-04"),
  details: { nap: false },
  endAt: Temporal.Instant.from(endAt),
  id: "sleep",
});

test("a refetch that changes nothing keeps the data it had", () => {
  const old = { activities: [sleep("2026-12-04T07:00:00Z")], metrics: [] };

  expect(
    keepUnchanged(old, {
      activities: [sleep("2026-12-04T07:00:00Z")],
      metrics: [],
    })
  ).toBe(old);
});

test("a changed row is new, and keeps the parts that didn't change", () => {
  const unchanged = { ...sleep("2026-12-03T07:00:00Z"), id: "night-before" };
  const old = [unchanged, sleep("2026-12-04T07:00:00Z")];
  const next = [
    { ...sleep("2026-12-03T07:00:00Z"), id: "night-before" },
    sleep("2026-12-04T07:30:00Z"),
  ];

  const kept = keepUnchanged(old, next) as typeof old;

  expect(kept[0]).toBe(unchanged);
  expect(kept[1]).not.toBe(old[1]);
  expect(kept[1]?.endAt).toBe(next[1]?.endAt);
  expect(kept[1]?.date).toBe(old[1]?.date);
  expect(kept[1]?.details).toBe(old[1]?.details);
});

test("a row that gained, lost or cleared a field is new", () => {
  const old = { id: "a", title: "Run" };

  const removed = keepUnchanged(old, { id: "a" });
  expect(removed).not.toBe(old);
  expect(removed).toStrictEqual({ id: "a" });
  expect(old).toEqual({ id: "a", title: "Run" });
  expect(
    keepUnchanged(old, { id: "a", note: undefined, title: "Run" })
  ).not.toBe(old);
  expect(keepUnchanged([old, old], [old])).toHaveLength(1);

  const date = Temporal.PlainDate.from("2026-12-04");
  const dated = { at: date };
  const cleared = keepUnchanged(dated, { at: null });
  expect(cleared).not.toBe(dated);
  expect(cleared).toEqual({ at: null });
  expect(dated.at).toBe(date);
});

const tasks = () => [
  { id: "b", title: "Run" },
  { id: "a", title: "Read" },
];

test("a row added at the front leaves the others as they were", () => {
  const old = tasks();
  const added = { id: "c", title: "Shop" };

  const kept = keepUnchanged(old, [added, ...tasks()]) as typeof old;

  expect(kept).toEqual([added, ...old]);
  expect(kept[1]).toBe(old[0]);
  expect(kept[2]).toBe(old[1]);
});

test("a reordered list is new, and holds the rows it had", () => {
  const old = tasks();

  const kept = keepUnchanged(old, tasks().toReversed()) as typeof old;

  expect(kept[0]).toBe(old[1]);
  expect(kept[1]).toBe(old[0]);
});

test("rows without an id are compared by position", () => {
  const old = [{ title: "Run" }, { title: "Read" }];

  const kept = keepUnchanged(old, [
    { title: "Run" },
    { title: "Shop" },
  ]) as typeof old;

  expect(kept[0]).toBe(old[0]);
  expect(kept[1]).toEqual({ title: "Shop" });
});
