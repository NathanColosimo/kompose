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

  expect(kept).not.toBe(old);
  expect(kept[0]).toBe(unchanged);
  expect(kept[1]).not.toBe(old[1]);
  expect(kept[1]?.endAt).toBe(next[1]?.endAt);
  expect(kept[1]?.date).toBe(old[1]?.date);
  expect(kept[1]?.details).toBe(old[1]?.details);
});

test("a row that gained, lost or cleared a field is new", () => {
  const old = { id: "a", title: "Run" };

  expect(keepUnchanged(old, { id: "a" })).toEqual({ id: "a" });
  expect(
    keepUnchanged(old, { id: "a", note: undefined, title: "Run" })
  ).not.toBe(old);
  expect(keepUnchanged([old], [old, old])).toHaveLength(2);
  expect(
    keepUnchanged({ at: Temporal.PlainDate.from("2026-12-04") }, { at: null })
  ).toEqual({ at: null });
});
