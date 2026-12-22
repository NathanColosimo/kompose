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

/** Tuesday: a flight all morning, a run, a standup and two meetings. */
const tuesday = [
  item("flight", at(7, 15), at(13, 35)),
  item("run", at(7, 30), at(8, 45)),
  item("standup", at(9, 30), at(9, 45)),
  item("deepWork", at(10), at(12)),
  item("roadmap", at(11), at(12)),
];

/** The flight and the two meetings alone. */
const flightDay = [
  item("flight", at(7, 15), at(13, 35)),
  item("deepWork", at(10), at(12)),
  item("roadmap", at(11), at(12)),
];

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

  test("gives items at the same time the same sides in any order", () => {
    const a = item("a", at(10), at(11));
    const b = item("b", at(10), at(11));
    expect(calculateCollisionLayout([b, a])).toEqual(
      calculateCollisionLayout([a, b])
    );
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

  test("puts every overlapping item in a lane of its own when nothing stacks", () => {
    // A 9–12 summit with a standup and a block of deep work inside it.
    const layout = calculateCollisionLayout(
      [
        item("summit", at(9), at(12)),
        item("standup", at(9, 30), at(9, 45)),
        item("deepWork", at(10), at(12)),
        item("retro", at(14), at(14, 45)),
      ],
      { stacks: false }
    );
    expect(layout.get("summit")).toMatchObject({
      columnIndex: 0,
      stackDepth: 0,
      totalColumns: 2,
      uncoveredMinutes: 180,
    });
    for (const id of ["standup", "deepWork"]) {
      expect(layout.get(id)).toMatchObject({
        columnIndex: 1,
        stackDepth: 0,
        totalColumns: 2,
      });
    }
    // Alone at its time, it keeps the whole width.
    expect(layout.get("retro")).toMatchObject({
      stackDepth: 0,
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
    // A 5-minute task and one right after it, drawn at least 24 minutes tall.
    const layout = calculateCollisionLayout(
      [item("first", at(10), at(10, 5)), item("next", at(10, 5), at(10, 10))],
      { minDrawnMinutes: 24 }
    );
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

  test("keeps at most maxColumns lanes, each taken by what starts first", () => {
    const twoLanes = calculateCollisionLayout(tuesday, {
      maxColumns: 2,
      stacks: false,
    });
    expect(twoLanes.get("flight")).toMatchObject({
      columnIndex: 0,
      hiddenBy: null,
      totalColumns: 2,
    });
    for (const id of ["run", "standup", "deepWork"]) {
      expect(twoLanes.get(id)).toMatchObject({
        columnIndex: 1,
        hiddenBy: null,
        totalColumns: 2,
      });
    }
    // Behind the last lane's block at 11.
    expect(twoLanes.get("roadmap")?.hiddenBy).toBe("deepWork");

    // One lane: the flight starts first, and hides all that starts in it.
    const oneLane = calculateCollisionLayout(tuesday, {
      maxColumns: 1,
      stacks: false,
    });
    expect(oneLane.get("flight")).toMatchObject({
      hiddenBy: null,
      totalColumns: 1,
    });
    for (const id of ["run", "standup", "deepWork", "roadmap"]) {
      expect(oneLane.get(id)?.hiddenBy).toBe("flight");
    }
  });

  test("gives a lane free at an item's start to that item", () => {
    // Monday: slides until 12:30, then lunch and a dentist at 12:30 and
    // planning from 1. The slides' lane is free at 12:30 for the dentist;
    // planning finds both lanes taken, and takes the dentist's from 1:15.
    const monday = [
      item("deepWork", at(10), at(12)),
      item("slides", at(11), at(12, 30)),
      item("lunch", at(12, 30), at(13, 30)),
      item("dentist", at(12, 30), at(13, 15)),
      item("planning", at(13), at(14, 30)),
    ];
    const twoLanes = calculateCollisionLayout(monday, {
      maxColumns: 2,
      stacks: false,
    });
    expect(twoLanes.get("lunch")).toMatchObject({
      columnIndex: 0,
      hiddenBy: null,
    });
    expect(twoLanes.get("dentist")).toMatchObject({
      columnIndex: 1,
      hiddenBy: null,
    });
    // Hidden at 1 behind the dentist, which still counts it.
    expect(twoLanes.get("planning")).toMatchObject({
      columnIndex: 1,
      continuesFrom: at(13, 15),
      hiddenBy: "dentist",
      uncoveredMinutes: 75,
    });

    // One lane: lunch, the longer of the two at 12:30, hides the rest and
    // counts both; planning, which outlasts it, is also drawn from 1:30.
    const oneLane = calculateCollisionLayout(monday, {
      maxColumns: 1,
      stacks: false,
    });
    expect(oneLane.get("deepWork")?.hiddenBy).toBeNull();
    // The slides outlast deep work: drawn from noon.
    expect(oneLane.get("slides")).toMatchObject({
      continuesFrom: at(12),
      hiddenBy: "deepWork",
    });
    expect(oneLane.get("lunch")?.hiddenBy).toBeNull();
    expect(oneLane.get("dentist")?.hiddenBy).toBe("lunch");
    expect(oneLane.get("planning")).toMatchObject({
      continuesFrom: at(13, 30),
      hiddenBy: "lunch",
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
        { maxColumns, stacks: maxColumns === 1 }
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
    const phone = calculateCollisionLayout(items, {
      maxColumns: 1,
      stacks: false,
    });
    expect(phone.get("b")?.uncoveredMinutes).toBe(15);
    expect(phone.get("c")?.hiddenBy).toBe("b");
  });

  test("leaves no lane free while a hidden item runs", () => {
    for (const items of busyDays(500)) {
      for (const maxColumns of [1, 2, 3]) {
        const layout = calculateCollisionLayout(items, {
          maxColumns,
          minDrawnMinutes: 0,
          stacks: false,
        });
        const drawnFrom = (each: (typeof items)[number]) => {
          const place = layout.get(each.id);
          return (
            place?.continuesFrom ?? (place?.hiddenBy ? null : each.startMinutes)
          );
        };
        for (let minute = at(8); minute < at(13); minute += 5) {
          const running = items.filter(
            (each) => each.startMinutes <= minute && each.endMinutes > minute
          );
          const shown = running.filter((each) => {
            const from = drawnFrom(each);
            return from !== null && from <= minute;
          });
          // Whatever runs unseen is behind a full set of lanes.
          if (shown.length < running.length) {
            const lanes = layout.get(running[0]?.id ?? "")?.totalColumns;
            expect(shown.length).toBe(lanes ?? 0);
          }
        }
      }
    }
  });

  test("a crowded group of long events keeps a titled lane", () => {
    const options = { maxColumns: 1, railMinutes: 180, stacks: false };
    const long = ["a", "b", "c", "d", "e"].map((id) => item(id, at(9), at(14)));
    for (const group of [long, [...long, item("meeting", at(10), at(11))]]) {
      const layout = calculateCollisionLayout(group, options);
      expect(layout.get("a")).toMatchObject({
        rail: null,
        rails: 0,
        totalColumns: 1,
      });
    }
  });

  test("draws a long item that would hide others as a rail beside them", () => {
    const layout = calculateCollisionLayout(tuesday, {
      maxColumns: 1,
      railMinutes: 180,
      stacks: false,
    });
    expect(layout.get("flight")).toMatchObject({ hiddenBy: null, rail: 0 });
    for (const id of ["run", "standup", "deepWork"]) {
      expect(layout.get(id)).toMatchObject({
        hiddenBy: null,
        rail: null,
        rails: 1,
        totalColumns: 1,
      });
    }
    expect(layout.get("roadmap")?.hiddenBy).toBe("deepWork");

    // With room for every lane, nothing is hidden and the flight is a block.
    const roomy = calculateCollisionLayout(tuesday, {
      maxColumns: 3,
      railMinutes: 180,
      stacks: false,
    });
    expect(roomy.get("flight")).toMatchObject({ rail: null, rails: 0 });

    // A 3-hour summit is no longer than that: it keeps its block.
    const thursday = calculateCollisionLayout(
      [
        item("summit", at(9), at(12)),
        item("standup", at(9, 30), at(9, 45)),
        item("deepWork", at(10), at(12)),
      ],
      { maxColumns: 1, railMinutes: 180, stacks: false }
    );
    expect(thursday.get("summit")).toMatchObject({ rail: null, rails: 0 });
    expect(thursday.get("deepWork")?.hiddenBy).toBe("summit");
  });

  test("keeps a long item a block where a rail hides no fewer", () => {
    // Room for two lanes, or a rail and one: with the flight a rail, the
    // roadmap review is still hidden behind deep work.
    const layout = calculateCollisionLayout(flightDay, {
      laneFits: (_id, lanes, rails) => lanes + rails <= 2,
      maxColumns: 2,
      railMinutes: 180,
      stacks: false,
    });
    expect(layout.get("flight")).toMatchObject({ rail: null, rails: 0 });
    expect(layout.get("roadmap")?.hiddenBy).toBe("deepWork");
  });

  test("keeps no more lanes than leave each title room to be read", () => {
    // "Roadmap" needs two lanes' width or more.
    const layout = calculateCollisionLayout(flightDay, {
      laneFits: (id, lanes) => id !== "roadmap" || lanes <= 2,
      maxColumns: 3,
      stacks: false,
    });
    expect(layout.get("flight")?.totalColumns).toBe(2);
    expect(layout.get("roadmap")?.hiddenBy).toBe("deepWork");
  });

  test("shows an item in a lane wherever items start", () => {
    for (const items of busyDays(500)) {
      for (const maxColumns of [1, 2, 3]) {
        const layout = calculateCollisionLayout(items, {
          maxColumns,
          minDrawnMinutes: 0,
          stacks: false,
        });
        for (const each of items) {
          const behind = layout.get(each.id)?.hiddenBy;
          if (!behind) {
            continue;
          }
          const host = items.find((other) => other.id === behind);
          const hostPlace = layout.get(behind);
          // The host is drawn where the item starts.
          expect(
            hostPlace?.hiddenBy === null ||
              (hostPlace?.continuesFrom ?? Number.POSITIVE_INFINITY) <=
                each.startMinutes
          ).toBe(true);
          expect(host?.startMinutes).toBeLessThanOrEqual(each.startMinutes);
          expect(host?.endMinutes).toBeGreaterThan(each.startMinutes);
        }
      }
    }
  });

  test("leaves lone items flat", () => {
    expect(calculateCollisionLayout([item("a", 0, 30)]).get("a")).toEqual({
      columnIndex: 0,
      columnSpan: 1,
      continuesFrom: null,
      hiddenBy: null,
      rail: null,
      rails: 0,
      stackDepth: 0,
      totalColumns: 1,
      uncoveredMinutes: 30,
      zIndex: 1,
    });
  });
});
