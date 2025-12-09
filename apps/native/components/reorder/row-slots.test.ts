import { describe, expect, test } from "bun:test";
import { inDragOrder, movedTo, slotAt, slotsAmong } from "./row-slots";

describe("the places a dragged row can take", () => {
  // Three other rows, 40, 80 and 40 points tall, in a stack from 100.
  const slots = slotsAmong([40, 80, 40], 100);

  test("are one more than the other rows, each under the rows before it", () => {
    expect(slots.tops).toEqual([100, 140, 220, 260]);
    expect(slots.middles).toEqual([120, 180, 240]);
  });

  test("change as its top edge passes the middle of another row", () => {
    expect(slotAt(slots.middles, 100)).toBe(0);
    expect(slotAt(slots.middles, 120)).toBe(0);
    expect(slotAt(slots.middles, 121)).toBe(1);
    expect(slotAt(slots.middles, 181)).toBe(2);
    expect(slotAt(slots.middles, 400)).toBe(3);
  });

  test("hold it where it is while it rests in any of them", () => {
    for (const [place, top] of slots.tops.entries()) {
      expect(slotAt(slots.middles, top)).toBe(place);
    }
  });

  test("are one, in a list of that row alone", () => {
    expect(slotsAmong([], 16)).toEqual({ middles: [], tops: [16] });
    expect(slotAt([], 300)).toBe(0);
  });
});

describe("rows in the order a drag has put them", () => {
  test("have the moved row at its new place among the others", () => {
    expect(movedTo(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(movedTo(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(movedTo(["a", "b", "c", "d"], 1, 1)).toEqual(["a", "b", "c", "d"]);
  });

  test("leave rows the drag isn't about where they are", () => {
    const rows = ["Today", "a", "b", "Later", "c", "new"];
    const idOf = (row: string) => (row.length === 1 ? row : null);
    expect(inDragOrder(rows, ["c", "a", "b"], idOf)).toEqual([
      "Today",
      "c",
      "a",
      "Later",
      "b",
      "new",
    ]);
  });

  test("skip a row that left the list while it was dragged", () => {
    expect(inDragOrder(["a", "c"], ["c", "b", "a"], (row) => row)).toEqual([
      "c",
      "a",
    ]);
  });
});
