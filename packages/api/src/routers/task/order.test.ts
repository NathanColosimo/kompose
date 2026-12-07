import { describe, expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import {
  inOrder,
  keyAt,
  keyBetween,
  keyForMove,
  SORT_KEY_PATTERN,
} from "./order";

const NOW = Date.parse("2026-12-06T12:00:00Z");

function task(id: string, createdAt: string, sortKey: string | null = null) {
  return { createdAt: Temporal.Instant.from(createdAt), id, sortKey };
}

describe("a key", () => {
  test("of a later time sorts first", () => {
    expect(keyAt(NOW + 1) < keyAt(NOW)).toBe(true);
    expect(keyAt(NOW) < keyAt(NOW - 86_400_000)).toBe(true);
  });

  test("between two others sorts between them", () => {
    const pairs = [
      [keyAt(NOW), keyAt(NOW - 1)],
      [keyAt(NOW), keyAt(NOW - 86_400_000)],
      ["a", "a0V"],
      ["a0V", "a1"],
      ["4z", "5"],
      ["4zzz", "5"],
      ["1", "3"],
    ] as const;
    for (const [above, below] of pairs) {
      const key = keyBetween({ above, below, now: NOW });
      expect(above < key && key < below).toBe(true);
      expect(key).toMatch(SORT_KEY_PATTERN);
    }
  });

  test("at the top is the time now, so a task made later lands above it", () => {
    const first = keyAt(NOW - 60_000);
    const top = keyBetween({ above: null, below: first, now: NOW });
    expect(top).toBe(keyAt(NOW));
    expect(keyAt(NOW + 1000) < top && top < first).toBe(true);
  });

  test("at the top still sorts first when this device's clock is behind", () => {
    const first = keyBetween({
      above: keyAt(NOW + 5000),
      below: keyAt(NOW + 4999),
      now: NOW,
    });
    const top = keyBetween({ above: null, below: first, now: NOW });
    expect(top < first).toBe(true);
  });

  test("at the bottom sorts last, and is no longer than a time", () => {
    let last = keyAt(NOW);
    for (let drop = 0; drop < 100; drop += 1) {
      const next = keyBetween({ above: last, below: null, now: NOW });
      expect(last < next).toBe(true);
      last = next;
    }
    expect(last.length).toBeLessThanOrEqual(8);
  });

  test("in an empty list is the time now", () => {
    expect(keyBetween({ above: null, below: null, now: NOW })).toBe(keyAt(NOW));
  });

  test("put a thousand times into one gap stays in order and short", () => {
    const top = keyAt(NOW);
    let below = keyAt(NOW - 1);
    for (let drop = 0; drop < 1000; drop += 1) {
      const key = keyBetween({ above: top, below, now: NOW });
      expect(top < key && key < below).toBe(true);
      below = key;
    }
    let above = top;
    for (let drop = 0; drop < 1000; drop += 1) {
      const key = keyBetween({ above, below, now: NOW });
      expect(above < key && key < below).toBe(true);
      above = key;
    }
    expect(below.length).toBeLessThan(400);
    expect(below).toMatch(SORT_KEY_PATTERN);
  });

  test("between two tasks that share one is that key", () => {
    expect(keyBetween({ above: "abc", below: "abc", now: NOW })).toBe("abc");
  });
});

describe("tasks in order", () => {
  const oldest = task("a", "2026-12-01T09:00:00Z");
  const middle = task("b", "2026-12-02T09:00:00Z");
  const newest = task("c", "2026-12-03T09:00:00Z");

  test("with no keys are the newest created first", () => {
    expect(inOrder([middle, oldest, newest])).toEqual([newest, middle, oldest]);
  });

  test("created in the same millisecond sort by ID", () => {
    const twin = { ...middle, id: "a-twin" };
    expect(inOrder([middle, twin])).toEqual([twin, middle]);
  });

  test("a moved task sits where it was put, among tasks never moved", () => {
    const list = [newest, middle, oldest];
    const moves = [
      { from: 0, to: 1, want: [middle, newest, oldest] },
      { from: 0, to: 2, want: [middle, oldest, newest] },
      { from: 2, to: 0, want: [oldest, newest, middle] },
      { from: 2, to: 1, want: [newest, oldest, middle] },
      { from: 1, to: 1, want: [newest, middle, oldest] },
    ];
    for (const { from, to, want } of moves) {
      const sortKey = keyForMove(list, { from, now: NOW, to });
      const moved = list.map((each, index) =>
        index === from ? { ...each, sortKey } : each
      );
      expect(inOrder(moved).map(({ id }) => id)).toEqual(
        want.map(({ id }) => id)
      );
    }
  });

  test("a new task lands above one that was moved to the top", () => {
    const top = keyForMove([newest, middle, oldest], {
      from: 2,
      now: NOW,
      to: 0,
    });
    const added = task("d", "2026-12-06T12:00:01Z");
    expect(inOrder([newest, { ...oldest, sortKey: top }, added])).toEqual([
      added,
      { ...oldest, sortKey: top },
      newest,
    ]);
  });

  test("every move in a list of keyed and unkeyed tasks lands where it was put", () => {
    let list = inOrder([
      task("a", "2026-12-01T09:00:00Z"),
      task("b", "2026-12-02T09:00:00Z", "5"),
      task("c", "2026-12-03T09:00:00Z"),
      task("d", "2026-12-04T09:00:00Z", keyAt(NOW)),
      task("e", "2026-12-05T09:00:00Z", "5"),
    ]);
    for (let from = 0; from < list.length; from += 1) {
      for (let to = 0; to < list.length; to += 1) {
        const moving = list[from];
        if (!moving) {
          throw new Error("no task to move");
        }
        const sortKey = keyForMove(list, { from, now: NOW, to });
        const next = inOrder(
          list.map((each) => (each === moving ? { ...each, sortKey } : each))
        );
        // "b" and "e" share a key, so a task put between them ties with both.
        if (sortKey !== "5") {
          expect(next.findIndex(({ id }) => id === moving.id)).toBe(to);
        }
        list = next;
      }
    }
  });
});
