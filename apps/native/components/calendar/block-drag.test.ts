/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import {
  changedTimes,
  columnUnder,
  edgePageDirection,
  edgeScrollSpeed,
  isHeadedTo,
  snapBlockMove,
  snapBlockResize,
} from "./block-drag";

test("a drag lands on the nearest slot", () => {
  expect(snapBlockMove({ startMinutes: 9 * 60, travelMinutes: 52 })).toBe(45);
  expect(snapBlockMove({ startMinutes: 9 * 60, travelMinutes: -6 })).toBe(0);
});

test("a drag lands on the day under the finger, of the days in view", () => {
  expect(columnUnder(115, 100, 3)).toBe(1);
  expect(columnUnder(96, 100, 3)).toBe(0);
  // A finger over the hour labels, or past the last day.
  expect(columnUnder(-30, 100, 3)).toBe(0);
  expect(columnUnder(350, 100, 3)).toBe(2);
});

test("a move a day later and two hours earlier keeps the length", () => {
  const start = Temporal.ZonedDateTime.from("2026-11-23T09:00[UTC]");
  const moved = changedTimes(start, start.add({ hours: 1 }), {
    days: 1,
    lengthen: 0,
    minutes: -120,
  });
  expect(moved.start.toPlainDateTime().toString()).toBe("2026-11-24T07:00:00");
  expect(moved.end.toPlainDateTime().toString()).toBe("2026-11-24T08:00:00");
});

test("a dragged bottom edge moves the end to the nearest slot", () => {
  const block = {
    edge: "end" as const,
    endMinutes: 10 * 60 + 20,
    startMinutes: 9 * 60,
  };
  expect(snapBlockResize({ ...block, travelMinutes: 30 }).lengthen).toBe(25);
  expect(snapBlockResize({ ...block, travelMinutes: 4 }).lengthen).toBe(0);
  const end = Temporal.ZonedDateTime.from("2026-11-23T10:20[UTC]");
  const resized = changedTimes(end.subtract({ minutes: 80 }), end, {
    days: 0,
    lengthen: 25,
    minutes: 0,
  });
  expect(resized.start.toPlainTime().toString()).toBe("09:00:00");
  expect(resized.end.toPlainTime().toString()).toBe("10:45:00");
});

test("a dragged top edge moves the start and keeps the end", () => {
  const block = {
    edge: "start" as const,
    endMinutes: 10 * 60,
    startMinutes: 9 * 60 + 5,
  };
  const change = snapBlockResize({ ...block, travelMinutes: -30 });
  expect(change).toEqual({ days: 0, lengthen: 35, minutes: -35 });
  expect(snapBlockResize({ ...block, travelMinutes: 4 }).minutes).toBe(0);
  const start = Temporal.ZonedDateTime.from("2026-11-23T09:05[UTC]");
  const resized = changedTimes(start, start.add({ minutes: 55 }), change);
  expect(resized.start.toPlainTime().toString()).toBe("08:30:00");
  expect(resized.end.toPlainTime().toString()).toBe("10:00:00");
});

test("a block is never shorter than a slot or longer than its day", () => {
  const block = { endMinutes: 10 * 60, startMinutes: 9 * 60 };
  const end = { ...block, edge: "end" as const };
  expect(snapBlockResize({ ...end, travelMinutes: -200 }).lengthen).toBe(-45);
  expect(snapBlockResize({ ...end, travelMinutes: 2000 }).lengthen).toBe(
    14 * 60
  );
  const start = { ...block, edge: "start" as const };
  expect(snapBlockResize({ ...start, travelMinutes: 200 }).minutes).toBe(45);
  expect(snapBlockResize({ ...start, travelMinutes: -2000 }).minutes).toBe(
    -9 * 60
  );
});

test("a drag lands on a slot, and a hold without one keeps the time", () => {
  const offGrid = { startMinutes: 23 * 60 + 50 };
  expect(snapBlockMove({ ...offGrid, travelMinutes: -15 })).toBe(-20);
  expect(snapBlockMove({ ...offGrid, travelMinutes: 3 })).toBe(0);
});

test("a dragged block starts inside its day", () => {
  expect(snapBlockMove({ startMinutes: 60, travelMinutes: -500 })).toBe(-60);
  expect(snapBlockMove({ startMinutes: 23 * 60, travelMinutes: 500 })).toBe(45);
});

test("a block held near the grid's top or bottom scrolls it, faster nearer", () => {
  const grid = { bottom: 800, top: 200 };
  expect(edgeScrollSpeed({ ...grid, y: 500 })).toBe(0);
  expect(edgeScrollSpeed({ ...grid, y: 264 })).toBe(0);
  const near = edgeScrollSpeed({ ...grid, y: 760 });
  const nearer = edgeScrollSpeed({ ...grid, y: 790 });
  expect(near).toBeGreaterThan(0);
  expect(nearer).toBeGreaterThan(near);
  // Past the edge is as fast as at it.
  expect(edgeScrollSpeed({ ...grid, y: 900 })).toBe(
    edgeScrollSpeed({ ...grid, y: 800 })
  );
  expect(edgeScrollSpeed({ ...grid, y: 210 })).toBe(-nearer);
});

test("a block held at a side edge pages toward that side", () => {
  const days = { left: 56, right: 440 };
  expect(edgePageDirection({ ...days, x: 60 })).toBe(-1);
  expect(edgePageDirection({ ...days, x: 30 })).toBe(-1);
  expect(edgePageDirection({ ...days, x: 250 })).toBe(0);
  expect(edgePageDirection({ ...days, x: 430 })).toBe(1);
});

test("a block taken near an edge waits to be dragged toward it", () => {
  // Held still, or moved away, at the left edge.
  expect(isHeadedTo(-1, 0)).toBe(false);
  expect(isHeadedTo(-1, 30)).toBe(false);
  expect(isHeadedTo(-1, -12)).toBe(true);
  // Down toward the bottom edge, whatever the scroll's speed there.
  expect(isHeadedTo(600, 11)).toBe(false);
  expect(isHeadedTo(600, 40)).toBe(true);
  expect(isHeadedTo(0, 40)).toBe(false);
});
