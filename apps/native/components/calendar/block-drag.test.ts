/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { changedTimes, snapBlockMove, snapBlockResize } from "./block-drag";

const threeDays = { dayWidth: 100, daysAfter: 1, daysBefore: 1 };

test("a drag lands on the day under the finger and the nearest slot", () => {
  expect(
    snapBlockMove({
      ...threeDays,
      fingerX: 115,
      startMinutes: 9 * 60,
      travelMinutes: 52,
    })
  ).toEqual({ days: 1, lengthen: 0, minutes: 45 });
  expect(
    snapBlockMove({
      ...threeDays,
      fingerX: 96,
      startMinutes: 9 * 60,
      travelMinutes: -6,
    })
  ).toEqual({ days: 0, lengthen: 0, minutes: 0 });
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
  const offGrid = { ...threeDays, fingerX: 50, startMinutes: 23 * 60 + 50 };
  expect(snapBlockMove({ ...offGrid, travelMinutes: -15 })).toEqual({
    days: 0,
    lengthen: 0,
    minutes: -20,
  });
  expect(snapBlockMove({ ...offGrid, travelMinutes: 3 })).toEqual({
    days: 0,
    lengthen: 0,
    minutes: 0,
  });
});

test("a drag stays on the visible days", () => {
  expect(
    snapBlockMove({
      ...threeDays,
      fingerX: -350,
      startMinutes: 9 * 60,
      travelMinutes: 0,
    })
  ).toEqual({ days: -1, lengthen: 0, minutes: 0 });
});
