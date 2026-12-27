import { expect, test } from "bun:test";
import { calculateCollisionLayout } from "../src/collision-utils";

const minutes = (time: string) => {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return hour * 60 + minute;
};

/** Lays out items given as `{ name: "9:00-10:30" }`, by name. */
function layOut(
  items: Record<string, string>,
  options?: Parameters<typeof calculateCollisionLayout>[1]
) {
  const layouts = calculateCollisionLayout(
    Object.entries(items).map(([id, times]) => {
      const [start = "", end = ""] = times.split("-");
      return {
        endMinutes: minutes(end),
        id,
        startMinutes: minutes(start),
        type: "task",
      };
    }),
    options
  );
  return Object.fromEntries(layouts);
}

const phone = {
  maxColumns: 4,
  minDrawnMinutes: 15,
  railMinutes: 180,
  stacks: false,
};

test("items that only touch each keep the whole width", () => {
  const whole = {
    columnIndex: 0,
    columnSpan: 1,
    stackDepth: 0,
    totalColumns: 1,
  };
  expect(layOut({ a: "9:00-10:00", b: "10:00-11:00" })).toMatchObject({
    a: { ...whole, hiddenBy: null, uncoveredMinutes: 60 },
    b: { ...whole, hiddenBy: null, uncoveredMinutes: 60 },
  });
});

test("29 minutes apart sit side by side, 30 minutes apart stack", () => {
  expect(layOut({ a: "9:00-12:00", b: "9:29-10:00" })).toMatchObject({
    a: { columnIndex: 0, stackDepth: 0, totalColumns: 2 },
    b: { columnIndex: 1, stackDepth: 0, totalColumns: 2 },
  });
  expect(layOut({ a: "9:00-12:00", b: "9:30-10:00" })).toMatchObject({
    a: { stackDepth: 0, totalColumns: 1, uncoveredMinutes: 30 },
    b: { stackDepth: 1, totalColumns: 1, uncoveredMinutes: 30 },
  });
});

test("a 5-minute task is laid out as the 15 minutes it is drawn", () => {
  expect(layOut({ a: "9:00-9:05", b: "9:14-10:00" })).toMatchObject({
    a: { columnIndex: 0, totalColumns: 2, uncoveredMinutes: 15 },
    b: { columnIndex: 1, totalColumns: 2 },
  });
  expect(layOut({ a: "9:00-9:05", b: "9:15-10:00" })).toMatchObject({
    a: { totalColumns: 1 },
    b: { totalColumns: 1 },
  });
});

test("of two that start together the longer is first and underneath", () => {
  expect(layOut({ short: "9:00-9:30", long: "9:00-11:00" })).toMatchObject({
    long: { columnIndex: 0, zIndex: 1 },
    short: { columnIndex: 1, zIndex: 2 },
  });
});

test("one that would cover a late member at once moves up beside it", () => {
  // b shows 10 minutes when c starts, so they share a level over a.
  expect(
    layOut({ a: "9:00-12:00", b: "9:20-11:00", c: "9:30-10:00" })
  ).toMatchObject({
    a: { stackDepth: 0, totalColumns: 1, uncoveredMinutes: 20 },
    b: { columnIndex: 0, stackDepth: 1, totalColumns: 2 },
    c: { columnIndex: 1, stackDepth: 1, totalColumns: 2 },
  });
  // b can't move: a would show only 10 minutes. So all three share a level.
  expect(
    layOut({ a: "9:00-12:00", b: "9:10-11:00", c: "9:24-10:00" })
  ).toMatchObject({
    a: { columnIndex: 0, stackDepth: 0, totalColumns: 3 },
    b: { columnIndex: 1, stackDepth: 0, totalColumns: 3 },
    c: { columnIndex: 2, stackDepth: 0, totalColumns: 3 },
  });
});

test("each level is one deeper than the deepest still running", () => {
  const day = layOut({
    all: "9:00-17:00",
    b: "10:00-12:00",
    c: "11:00-11:30",
    d: "13:00-14:00",
    e: "17:00-18:00",
  });
  expect(day).toMatchObject({
    all: { stackDepth: 0, uncoveredMinutes: 60 },
    b: { stackDepth: 1, uncoveredMinutes: 60 },
    c: { stackDepth: 2, uncoveredMinutes: 30 },
    d: { stackDepth: 1, uncoveredMinutes: 60 },
    e: { stackDepth: 0, uncoveredMinutes: 60 },
  });
});

test("an item takes the first free column and widens into the next", () => {
  expect(
    layOut({
      a: "9:00-9:30",
      b: "9:00-9:20",
      c: "9:00-9:15",
      d: "9:20-9:50",
    })
  ).toMatchObject({
    a: { columnIndex: 0, columnSpan: 1, totalColumns: 3 },
    b: { columnIndex: 1, columnSpan: 1, totalColumns: 3 },
    c: { columnIndex: 2, columnSpan: 1, totalColumns: 3 },
    d: { columnIndex: 1, columnSpan: 2, totalColumns: 3 },
  });
});

test("past the last column an item hides until a column frees", () => {
  const two = { maxColumns: 2 };
  expect(
    layOut({ a: "9:00-10:00", b: "9:00-9:30", c: "9:10-9:50" }, two)
  ).toMatchObject({
    a: { hiddenBy: null, totalColumns: 2 },
    b: { hiddenBy: null, totalColumns: 2 },
    c: {
      columnIndex: 1,
      continuesFrom: 570,
      hiddenBy: "b",
      totalColumns: 2,
      uncoveredMinutes: 20,
    },
  });
  // Over before a column frees, it is never drawn.
  expect(
    layOut({ a: "9:00-10:00", b: "9:00-9:30", c: "9:10-9:30" }, two).c
  ).toMatchObject({ continuesFrom: null, hiddenBy: "b", uncoveredMinutes: 0 });
});

test("the phone puts any overlap side by side and uses a lane again", () => {
  expect(
    layOut({ a: "9:00-12:00", b: "10:00-11:00", c: "11:00-11:30" }, phone)
  ).toMatchObject({
    a: {
      columnIndex: 0,
      stackDepth: 0,
      totalColumns: 2,
      uncoveredMinutes: 180,
    },
    b: { columnIndex: 1, stackDepth: 0, totalColumns: 2 },
    c: { columnIndex: 1, stackDepth: 0, totalColumns: 2 },
  });
});

test("the phone draws the last minutes of a hidden item at full height", () => {
  expect(
    layOut({ a: "9:00-9:30", b: "9:10-9:35" }, { ...phone, maxColumns: 1 }).b
  ).toMatchObject({ continuesFrom: 570, hiddenBy: "a", uncoveredMinutes: 15 });
});

test("the phone uses fewer lanes when a title doesn't fit", () => {
  const day = { a: "9:00-10:00", b: "9:00-9:50", c: "9:00-9:40" };
  const laneFits = (id: string, lanes: number) => id !== "b" || lanes <= 2;
  expect(layOut(day, { ...phone, laneFits })).toMatchObject({
    a: { columnIndex: 0, totalColumns: 2 },
    b: { columnIndex: 1, totalColumns: 2 },
    c: { continuesFrom: null, hiddenBy: "b", totalColumns: 2 },
  });
});

test("one item over 3 hours becomes a rail when that hides fewer", () => {
  const two = { ...phone, maxColumns: 2 };
  const meetings = { b: "10:00-11:00", c: "10:00-10:50" };
  expect(layOut({ a: "9:00-12:01", ...meetings }, two)).toMatchObject({
    a: { hiddenBy: null, rail: 0, rails: 1, uncoveredMinutes: 181 },
    b: {
      columnIndex: 0,
      hiddenBy: null,
      rail: null,
      rails: 1,
      totalColumns: 2,
    },
    c: {
      columnIndex: 1,
      hiddenBy: null,
      rail: null,
      rails: 1,
      totalColumns: 2,
    },
  });
  // Exactly 3 hours is not a rail, nor is anything when nothing is hidden,
  // nor either of two long items.
  expect(layOut({ a: "9:00-12:00", ...meetings }, two)).toMatchObject({
    a: { rail: null, rails: 0 },
    c: { hiddenBy: "b" },
  });
  expect(layOut({ a: "9:00-12:01", b: "10:00-11:00" }, two)).toMatchObject({
    a: { rail: null, rails: 0 },
  });
  expect(
    layOut({ a: "9:00-13:00", z: "9:00-12:30", ...meetings }, two)
  ).toMatchObject({ a: { rails: 0 }, z: { rails: 0 } });
});
