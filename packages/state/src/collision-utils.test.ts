import { describe, expect, test } from "bun:test";
import type { PositionedItem } from "./collision-utils";
import { calculateCollisionLayout } from "./collision-utils";

const item = (id: string, start: number, end: number): PositionedItem => ({
  endMinutes: end,
  id,
  startMinutes: start,
  type: "google-event",
});

const at = (hour: number, minute = 0) => hour * 60 + minute;

/** `count` random busy mornings, from a fixed seed so a failure reproduces. */
function busyDays(count: number) {
  let seed = 1;
  const random = () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };
  const lengths = [5, 15, 30, 45, 60, 90, 120];
  return Array.from({ length: count }, () =>
    Array.from({ length: 2 + Math.floor(random() * 7) }, (_, i) => {
      const start = at(8) + Math.floor(random() * 24) * 5;
      const length = lengths[Math.floor(random() * lengths.length)] ?? 30;
      return item(`i${i}`, start, start + length);
    })
  );
}

describe("calculateCollisionLayout", () => {
  test("puts items that start together side by side", () => {
    const layout = calculateCollisionLayout([
      item("a", at(10), at(11)),
      item("b", at(10), at(11)),
    ]);
    expect(layout.get("a")).toMatchObject({
      columnIndex: 0,
      stackDepth: 0,
      totalColumns: 2,
    });
    expect(layout.get("b")).toMatchObject({
      columnIndex: 1,
      stackDepth: 0,
      totalColumns: 2,
    });
  });

  test("keeps a long block full width under meetings that start inside it", () => {
    // A busy morning: a 9–12 block, two meetings at 9:30, two at 10:00 and
    // 10:15, and one at 10:30.
    const layout = calculateCollisionLayout([
      item("hiring", at(9), at(12)),
      item("standup", at(9, 30), at(9, 45)),
      item("oneOnOne", at(9, 30), at(10)),
      item("roadmap", at(10), at(11)),
      item("prep", at(10, 15), at(10, 45)),
      item("vendor", at(10, 30), at(11, 15)),
    ]);
    expect(layout.get("hiring")).toMatchObject({
      stackDepth: 0,
      totalColumns: 1,
    });
    // Each pair shares the width inside a one-level indent.
    expect(layout.get("standup")).toMatchObject({
      stackDepth: 1,
      totalColumns: 2,
    });
    expect(layout.get("oneOnOne")).toMatchObject({
      stackDepth: 1,
      totalColumns: 2,
    });
    expect(
      new Set([
        layout.get("standup")?.columnIndex,
        layout.get("oneOnOne")?.columnIndex,
      ])
    ).toEqual(new Set([0, 1]));
    expect(layout.get("roadmap")).toMatchObject({
      columnIndex: 0,
      stackDepth: 1,
      totalColumns: 2,
    });
    expect(layout.get("prep")).toMatchObject({
      columnIndex: 1,
      stackDepth: 1,
      totalColumns: 2,
    });
    // Starts 30 minutes into the 10:00 pair, so it sits one level deeper.
    expect(layout.get("vendor")).toMatchObject({
      stackDepth: 2,
      totalColumns: 1,
    });
  });

  test("never covers an item before a line of it shows", () => {
    const layout = calculateCollisionLayout([
      item("block", at(10), at(12)),
      item("early", at(10, 25), at(11, 15)),
      item("late", at(10, 30), at(11, 30)),
    ]);
    // Stacking "late" on its own would leave 5 minutes of "early" in view,
    // so the two sit side by side, together stacked on "block".
    expect(layout.get("block")).toMatchObject({
      stackDepth: 0,
      totalColumns: 1,
      uncoveredMinutes: 25,
    });
    expect(layout.get("early")).toMatchObject({
      stackDepth: 1,
      totalColumns: 2,
    });
    expect(layout.get("late")).toMatchObject({
      stackDepth: 1,
      totalColumns: 2,
    });
  });

  test("moves every member that would show under 15 minutes", () => {
    for (const items of [
      [
        item("a", at(10), at(11)),
        item("b", at(10, 5), at(10, 35)),
        item("c", at(10, 15), at(11)),
        item("d", at(10, 25), at(11)),
      ],
      [
        item("a", at(10), at(11)),
        item("b", at(10, 10), at(11)),
        item("c", at(10, 20), at(11)),
        item("d", at(10, 30), at(11)),
      ],
    ]) {
      const layout = calculateCollisionLayout(items);
      for (const { id, startMinutes, endMinutes } of items) {
        expect(layout.get(id)?.uncoveredMinutes).toBeGreaterThanOrEqual(
          Math.min(15, endMinutes - startMinutes)
        );
      }
    }
  });

  test("shows 15 minutes of every item on random busy days", () => {
    for (const items of busyDays(2000)) {
      const layout = calculateCollisionLayout(items);
      for (const { endMinutes, id, startMinutes } of items) {
        const drawn = Math.max(15, endMinutes - startMinutes);
        expect(layout.get(id)?.uncoveredMinutes).toBeGreaterThanOrEqual(
          Math.min(15, drawn)
        );
      }
    }
  });

  test("keeps items that start close to their group's start side by side", () => {
    const layout = calculateCollisionLayout([
      item("a", at(10), at(11)),
      item("b", at(10, 5), at(11)),
      item("c", at(10, 10), at(11)),
    ]);
    expect(layout.get("c")).toMatchObject({ stackDepth: 0, totalColumns: 3 });
  });

  test("reports how much of an item shows above the group drawn on it", () => {
    const layout = calculateCollisionLayout([
      item("roadmap", at(10), at(11)),
      item("prep", at(10, 15), at(10, 45)),
      item("vendor", at(10, 30), at(11, 15)),
    ]);
    // Vendor call starts a deeper group at 10:30, on top of both.
    expect(layout.get("roadmap")?.uncoveredMinutes).toBe(30);
    expect(layout.get("prep")?.uncoveredMinutes).toBe(15);
    expect(layout.get("vendor")?.uncoveredMinutes).toBe(45);
  });

  test("draws later starts on top", () => {
    const layout = calculateCollisionLayout([
      item("late", at(10), at(11)),
      item("early", at(9), at(12)),
    ]);
    expect(layout.get("early")?.zIndex).toBeLessThan(
      layout.get("late")?.zIndex ?? 0
    );
  });

  test("widens an item into a free column beside it", () => {
    const layout = calculateCollisionLayout([
      item("long", at(10), at(11)),
      item("first", at(10), at(10, 15)),
      item("second", at(10, 5), at(10, 20)),
      item("later", at(10, 20), at(10, 50)),
    ]);
    expect(layout.get("second")).toMatchObject({ columnIndex: 2 });
    // "later" reuses column 1 and spreads into column 2, free by then.
    expect(layout.get("later")).toMatchObject({
      columnIndex: 1,
      columnSpan: 2,
      totalColumns: 3,
    });
  });

  test("lays out short items at their drawn height", () => {
    // A 5-minute task and one right after it, each drawn 15 minutes tall.
    const layout = calculateCollisionLayout([
      item("first", at(10), at(10, 5)),
      item("next", at(10, 5), at(10, 10)),
    ]);
    expect(layout.get("first")?.totalColumns).toBe(2);
    expect(layout.get("next")?.totalColumns).toBe(2);
  });

  test("puts zero-length items at the same time side by side", () => {
    const layout = calculateCollisionLayout([
      item("a", at(9), at(9)),
      item("b", at(9), at(9)),
    ]);
    expect(layout.get("a")?.totalColumns).toBe(2);
  });

  test("hides an item that finds every lane taken until one frees", () => {
    const items = [
      item("lunch", at(12, 30), at(13, 30)),
      item("dentist", at(12, 30), at(13, 15)),
      item("planning", at(12, 45), at(14, 30)),
    ];
    const layout = calculateCollisionLayout(items, { maxColumns: 2 });
    expect(layout.get("lunch")).toMatchObject({ columnIndex: 0 });
    expect(layout.get("planning")).toMatchObject({
      columnIndex: 1,
      continuesFrom: at(13, 15),
      hiddenBy: "dentist",
      uncoveredMinutes: 75,
    });
    const whole = calculateCollisionLayout(items, {
      maxColumns: 2,
      resumes: false,
    });
    expect(whole.get("planning")).toMatchObject({
      continuesFrom: null,
      hiddenBy: "dentist",
    });
  });

  test("an expired item never resumes or takes the next free lane", () => {
    for (const maxColumns of [1, 4]) {
      const layout = calculateCollisionLayout(
        [
          ...Array.from({ length: maxColumns }, (_, i) =>
            item(String(i), at(9), at(9, 15))
          ),
          item("short", at(9, 10), at(9, 15)),
          item("next", at(9, 20), at(9, 25)),
        ],
        { maxColumns }
      );
      expect(layout.get("short")?.continuesFrom).toBeNull();
      expect(layout.get("next")?.hiddenBy).toBeNull();
    }
  });

  test("a resumed block gives back its lane when its visible part ends", () => {
    const items = [
      item("a", at(9), at(9, 15)),
      item("b", at(9, 10), at(9, 20)),
      item("c", at(9, 20), at(9, 25)),
    ];
    for (const maxColumns of [1, 4]) {
      const others = Array.from({ length: maxColumns - 1 }, (_, i) =>
        item(String(i), at(9), at(10))
      );
      const web = calculateCollisionLayout([...others, ...items], {
        maxColumns,
      });
      expect(web.get("b")?.continuesFrom).toBe(at(9, 15));
      expect(web.get("b")?.uncoveredMinutes).toBe(5);
      expect(web.get("c")?.hiddenBy).toBeNull();
    }
  });

  test("leaves no lane free while a hidden item runs", () => {
    for (const items of busyDays(500)) {
      for (const maxColumns of [1, 2, 3]) {
        const layout = calculateCollisionLayout(items, { maxColumns });
        const isShown = ({ endMinutes, id, startMinutes }: PositionedItem) => {
          const { continuesFrom, hiddenBy } = layout.get(id) ?? {};
          const from = hiddenBy ? continuesFrom : startMinutes;
          return (minute: number) =>
            from != null &&
            from <= minute &&
            minute < Math.max(endMinutes, startMinutes + (hiddenBy ? 0 : 15));
        };
        for (const hidden of items.filter(
          ({ id }) => layout.get(id)?.hiddenBy
        )) {
          const { group, totalColumns } = layout.get(hidden.id) ?? {};
          const beside = items.filter(
            ({ id }) => layout.get(id)?.group === group
          );
          for (
            let minute = hidden.startMinutes;
            minute < hidden.endMinutes;
            minute += 5
          ) {
            if (!isShown(hidden)(minute)) {
              expect(
                beside.filter((each) => isShown(each)(minute)).length
              ).toBe(totalColumns ?? 0);
            }
          }
        }
      }
    }
  });

  test("leaves lone items flat", () => {
    expect(calculateCollisionLayout([item("a", 0, 30)]).get("a")).toEqual({
      columnIndex: 0,
      columnSpan: 1,
      continuesFrom: null,
      group: 0,
      hiddenBy: null,
      stackDepth: 0,
      totalColumns: 1,
      uncoveredMinutes: 30,
      zIndex: 1,
    });
  });
});
