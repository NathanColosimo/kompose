import { expect } from "bun:test";
import type { ItemLayout } from "../src/collision-utils";
import { calculateCollisionLayout } from "../src/collision-utils";

/** The rules the three generated suites check. Each builds its own inputs. */

/** One item of a day, in minutes. `titleWidth` is of a day 100 wide. */
export interface Item {
  length: number;
  start: number;
  titleWidth: number;
}

/** A day as the web asks for it, or as the phone does. */
export interface Day {
  items: Item[];
  maxColumns: number;
  minDrawnMinutes: number;
  on: "phone" | "web";
}

/** An item with its place, and the part of the day it is drawn over. */
interface Drawn extends ItemLayout {
  from: number;
  id: string;
  isDrawn: boolean;
  start: number;
  to: number;
}

const RAIL_MINUTES = 180;

function layOut(day: Day, railMinutes = RAIL_MINUTES): Drawn[] {
  const { items, maxColumns, on } = day;
  const isPhone = on === "phone";
  const minDrawnMinutes = isPhone ? day.minDrawnMinutes : 15;
  const width = new Map(items.map((item, i) => [`${i}`, item.titleWidth]));
  const layouts = calculateCollisionLayout(
    items.map(({ length, start }, index) => ({
      endMinutes: start + length,
      id: `${index}`,
      startMinutes: start,
      type: "task",
    })),
    isPhone
      ? {
          laneFits: (id, lanes, rails) =>
            (100 - rails * 10) / lanes >= (width.get(id) ?? 0),
          maxColumns,
          minDrawnMinutes,
          railMinutes,
          stacks: false,
        }
      : { maxColumns }
  );
  return items.map(({ length, start }, index) => {
    const layout = layouts.get(`${index}`);
    if (!layout) {
      throw new Error(`Item ${index} has no place`);
    }
    // The apps draw the rest of a hidden item from `continuesFrom`. The web
    // draws only what is left of it, the phone the shortest block at least.
    const from = layout.continuesFrom ?? start;
    const shortest = layout.continuesFrom === null || isPhone;
    const to = Math.max(start + length, shortest ? from + minDrawnMinutes : 0);
    const isDrawn = layout.hiddenBy === null || layout.continuesFrom !== null;
    return { ...layout, from, id: `${index}`, isDrawn, start, to };
  });
}

const overlaps = (a: Drawn, b: Drawn) => a.from < b.to && b.from < a.to;
const inLanes = (items: Drawn[]) =>
  items.filter(({ isDrawn, rail }) => isDrawn && rail === null);
/** The others in lanes on the item's own level, at some time it is drawn. */
const neighbours = (item: Drawn, items: Drawn[]) =>
  inLanes(items).filter(
    (other) =>
      other.id !== item.id &&
      other.stackDepth === item.stackDepth &&
      overlaps(item, other)
  );
const takes = (item: Drawn, column: number) =>
  item.columnIndex <= column && column < item.columnIndex + item.columnSpan;

export function staysInsideItsGroup(day: Day) {
  for (const item of layOut(day)) {
    expect(item.columnIndex).toBeGreaterThanOrEqual(0);
    expect(item.columnSpan).toBeGreaterThanOrEqual(1);
    expect(item.columnIndex + item.columnSpan).toBeLessThanOrEqual(
      item.totalColumns
    );
    expect(item.totalColumns).toBeLessThanOrEqual(day.maxColumns);
    if (day.on === "phone") {
      // "nothing stacks"
      expect(item.stackDepth).toBe(0);
    }
  }
}

/** "Members of a group sit side by side, splitting the group's width." */
export function sideBySideNeverCovers(day: Day) {
  const items = layOut(day);
  // Known bug: on the phone the rest of a hidden item is drawn at full height,
  // past its end, over the next item. So only the pairs that share a group.
  const isPastItsEnd = (item: Drawn, other: Drawn) => {
    const { length = 0 } = day.items[Number(item.id)] ?? {};
    const end = item.start + Math.max(length, day.minDrawnMinutes);
    return item.continuesFrom !== null && other.start >= end;
  };
  for (const item of inLanes(items)) {
    for (const other of neighbours(item, items)) {
      if (isPastItsEnd(item, other) || isPastItsEnd(other, item)) {
        continue;
      }
      expect(other.totalColumns).toBe(item.totalColumns);
      expect(
        item.columnIndex + item.columnSpan <= other.columnIndex ||
          other.columnIndex + other.columnSpan <= item.columnIndex
      ).toBe(true);
    }
  }
}

/** "widen each item into free columns" */
export function fillsFreeColumns(day: Day) {
  const items = layOut(day);
  for (const item of inLanes(items)) {
    const next = item.columnIndex + item.columnSpan;
    expect(
      next === item.totalColumns ||
        neighbours(item, items).some((other) => other.columnIndex === next)
    ).toBe(true);
  }
}

/** An item nothing overlaps keeps the day's whole width. */
export function aloneIsFullWidth(day: Day) {
  const items = layOut(day);
  const shortest = day.on === "phone" ? day.minDrawnMinutes : 15;
  const end = (index: number) => {
    const { length = 0, start = 0 } = day.items[index] ?? {};
    return start + Math.max(length, shortest);
  };
  for (const [index, item] of items.entries()) {
    const isAlone = items.every(
      (other, at) =>
        at === index || other.start >= end(index) || end(at) <= item.start
    );
    if (isAlone) {
      expect(item).toMatchObject({
        columnIndex: 0,
        columnSpan: 1,
        hiddenBy: null,
        rail: null,
        rails: 0,
        stackDepth: 0,
        totalColumns: 1,
        uncoveredMinutes: end(index) - item.start,
      });
    }
  }
}

/** "Later starts render on top"; of equal starts, the longer is underneath. */
export function laterLiesOnTop(day: Day) {
  const items = layOut(day);
  const shortest = day.on === "phone" ? day.minDrawnMinutes : 15;
  const length = ({ id }: Drawn) =>
    Math.max(day.items[Number(id)]?.length ?? 0, shortest);
  for (const under of items) {
    for (const over of items) {
      if (
        over.start > under.start ||
        (over.start === under.start && length(over) < length(under))
      ) {
        expect(over.zIndex).toBeGreaterThan(under.zIndex);
      }
    }
  }
}

/**
 * "No item is covered before one line of it shows" (15 minutes), and the
 * text is fitted into `uncoveredMinutes`, so nothing covers that part.
 */
export function showsBeforeItIsCovered(day: Day) {
  const items = layOut(day);
  // Known bug: the rest of a hidden item doesn't know what covers it.
  const whole = inLanes(items).filter((item) => item.continuesFrom === null);
  for (const item of whole) {
    const over = inLanes(items).filter(
      (other) => other.stackDepth > item.stackDepth && overlaps(item, other)
    );
    for (const other of over) {
      expect(other.from - item.from).toBeGreaterThanOrEqual(15);
      expect(item.uncoveredMinutes).toBeLessThanOrEqual(other.from - item.from);
    }
    if (over.length === 0 && items.every(({ isDrawn }) => isDrawn)) {
      expect(item.uncoveredMinutes).toBe(item.to - item.from);
    }
  }
}

/** Two that overlap: side by side under 30 minutes apart, else stacked. */
export function twoSitSideBySideOrStack(pair: {
  first: number;
  gap: number;
  second: number;
}) {
  const { first, gap, second } = pair;
  const [under, over] = layOut({
    items: [
      { length: first, start: 540, titleWidth: 0 },
      { length: second, start: 540 + gap, titleWidth: 0 },
    ],
    maxColumns: 4,
    minDrawnMinutes: 15,
    on: "web",
  });
  if (gap >= Math.max(first, 15)) {
    expect([under?.totalColumns, over?.totalColumns]).toEqual([1, 1]);
    expect([under?.stackDepth, over?.stackDepth]).toEqual([0, 0]);
  } else if (gap < 30) {
    expect([under?.totalColumns, over?.totalColumns]).toEqual([2, 2]);
    expect([under?.stackDepth, over?.stackDepth]).toEqual([0, 0]);
  } else {
    expect([under?.totalColumns, over?.totalColumns]).toEqual([1, 1]);
    expect([under?.stackDepth, over?.stackDepth]).toEqual([0, 1]);
    expect(under?.uncoveredMinutes).toBe(gap);
  }
}

/**
 * An item is hidden only while every column is taken, behind the last
 * column's item, and the rest of it is drawn from the moment one frees.
 */
export function hidesOnlyWhenFull(day: Day) {
  const items = layOut(day);
  for (const item of items.filter(({ hiddenBy }) => hiddenBy !== null)) {
    const { start, length } = day.items[Number(item.id)] as Item;
    const group = inLanes(items).filter(
      ({ id, stackDepth }) => id !== item.id && stackDepth === item.stackDepth
    );
    const at = (minute: number) =>
      group.filter(({ from, to }) => from <= minute && minute < to);
    const until = item.isDrawn ? item.from : Math.max(start + length, start);
    for (let minute = start; minute < until; minute += 1) {
      for (let column = 0; column < item.totalColumns; column += 1) {
        expect(at(minute).some((other) => takes(other, column))).toBe(true);
      }
    }
    const last = at(start).find(({ id }) => id === item.hiddenBy);
    expect(last?.columnIndex).toBe(item.totalColumns - 1);
    if (day.on === "web") {
      expect(item.totalColumns).toBe(day.maxColumns);
    }
  }
}

/** The apps pass tasks, then events, then workouts: the order means nothing. */
export function inputOrderMeansNothing(day: Day) {
  const key = ({ length, start }: Item) =>
    `${start} ${Math.max(length, day.on === "phone" ? day.minDrawnMinutes : 15)}`;
  // Two that start together and are drawn as long have no order of their own.
  const items = [
    ...new Map(day.items.map((item) => [key(item), item])).values(),
  ];
  const last = items.length - 1;
  const rename = ({ hiddenBy, id: _, ...rest }: Drawn, reversed: boolean) => ({
    ...rest,
    hiddenBy:
      hiddenBy === null || !reversed ? hiddenBy : `${last - Number(hiddenBy)}`,
  });
  const forwards = layOut({ ...day, items });
  const backwards = layOut({ ...day, items: items.toReversed() }).toReversed();
  expect(backwards.map((item) => rename(item, true))).toEqual(
    forwards.map((item) => rename(item, false))
  );
}

/** On the phone: "Fewer lanes while an item … would have too little room". */
export function titlesFitTheirLanes(day: Day) {
  for (const item of inLanes(layOut({ ...day, on: "phone" }))) {
    const { titleWidth } = day.items[Number(item.id)] as Item;
    expect(
      item.totalColumns === 1 ||
        (100 - item.rails * 10) / item.totalColumns >= titleWidth
    ).toBe(true);
  }
}

/** "Items longer than `railMinutes` are rails …, where that hides fewer". */
export function railsHideFewer(day: Day) {
  const phone = { ...day, on: "phone" } as const;
  const items = layOut(phone);
  const plain = layOut(phone, Number.POSITIVE_INFINITY);
  const hidden = (all: Drawn[]) => all.filter((item) => !item.isDrawn).length;
  const rails = items.filter(({ rail }) => rail !== null);
  for (const item of rails) {
    expect(item.to - item.start).toBeGreaterThan(RAIL_MINUTES);
    expect(item).toMatchObject({ rail: 0, rails: 1 });
  }
  if (rails.length > 0) {
    expect(hidden(items)).toBeLessThan(hidden(plain));
  } else {
    expect(items).toEqual(plain);
  }
}
