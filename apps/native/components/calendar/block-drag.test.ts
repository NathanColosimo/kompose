/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import {
  allDayDates,
  carriedChange,
  carriedTimes,
  changedTimes,
  columnUnder,
  edgePageDirection,
  edgeScrollSpeed,
  INTO_TRAY,
  isHeadedTo,
  isOverAllDayRow,
  isOverTray,
  isOverTrayButtonCorner,
  isUnchanged,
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
    allDay: false,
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
    allDay: false,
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
  expect(change).toEqual({
    allDay: false,
    days: 0,
    lengthen: 35,
    minutes: -35,
  });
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

test("a finger above the hours has what it carries in the all-day row, and takes it back out a little way in", () => {
  const gridTop = 200;
  expect(isOverAllDayRow(199, gridTop, false)).toBe(true);
  expect(isOverAllDayRow(200, gridTop, false)).toBe(false);
  // On the line between them it stays where it was.
  expect(isOverAllDayRow(203, gridTop, true)).toBe(true);
  expect(isOverAllDayRow(206, gridTop, true)).toBe(false);
});

test("a carried block is all day over the row, and has a time over the hours", () => {
  const carried = {
    days: 1,
    fingerMinutes: 14 * 60 + 40,
    startMinutes: 9 * 60,
    travelMinutes: 62,
  };
  // Over the row it keeps only its day.
  expect(carriedChange({ ...carried, fromRow: false, overRow: true })).toEqual({
    allDay: true,
    days: 1,
    lengthen: 0,
    minutes: 0,
  });
  // A block of the hours moves as its top moves.
  expect(
    carriedChange({ ...carried, fromRow: false, overRow: false }).minutes
  ).toBe(60);
  // A bar from the row starts at the quarter hour under the finger.
  expect(carriedChange({ ...carried, fromRow: true, overRow: false })).toEqual({
    allDay: false,
    days: 1,
    lengthen: 0,
    minutes: 14 * 60 + 30,
  });
  // Never past the day's last slot.
  expect(
    carriedChange({
      ...carried,
      fingerMinutes: 24 * 60 + 20,
      fromRow: true,
      overRow: false,
    }).minutes
  ).toBe(23 * 60 + 45);
});

test("a drag that comes back to where it took the block changes nothing", () => {
  const none = { days: 0, lengthen: 0, minutes: 0 };
  const block = { fromRow: false };
  const bar = { fromRow: true };
  const chip = { fromRow: true, fromTray: true };
  expect(isUnchanged({ ...none, allDay: false }, block)).toBe(true);
  expect(isUnchanged({ ...none, allDay: true }, bar)).toBe(true);
  // The same day, but out of the row or into it.
  expect(isUnchanged({ ...none, allDay: false }, bar)).toBe(false);
  expect(isUnchanged({ ...none, allDay: true }, block)).toBe(false);
  // Into the tray, or out of it onto the first day in view.
  expect(isUnchanged(INTO_TRAY, block)).toBe(false);
  expect(isUnchanged(INTO_TRAY, chip)).toBe(true);
  expect(isUnchanged({ ...none, allDay: true }, chip)).toBe(false);
});

test("a task is over the tray below the grid, or on its button when it is closed", () => {
  const tray = { buttonRight: 70, gridBottom: 700 };
  expect(isOverTray({ ...tray, isOpen: true, x: 300, y: 720 })).toBe(true);
  expect(isOverTray({ ...tray, isOpen: true, x: 300, y: 690 })).toBe(false);
  expect(isOverTray({ ...tray, isOpen: false, x: 40, y: 720 })).toBe(true);
  // Closed, the rest of the tab bar's row is the grid's bottom edge.
  expect(isOverTray({ ...tray, isOpen: false, x: 300, y: 720 })).toBe(false);
});

test("a task on its way down to the closed tray's button holds the grid still", () => {
  const corner = { bottom: 790, left: 56 };
  // Where a slow drag down to the button turned the page, and the button.
  expect(isOverTrayButtonCorner({ ...corner, x: 66, y: 715 })).toBe(true);
  expect(isOverTrayButtonCorner({ ...corner, x: 32, y: 822 })).toBe(true);
  // Higher up the left edge it pages, and right of the zone it scrolls.
  expect(isOverTrayButtonCorner({ ...corner, x: 66, y: 600 })).toBe(false);
  expect(isOverTrayButtonCorner({ ...corner, x: 120, y: 780 })).toBe(false);
});

test("a timed event is all day on the days it covers", () => {
  const at = (time: string) => Temporal.ZonedDateTime.from(`${time}[UTC]`);
  const days = (start: string, end: string) => {
    const all = allDayDates(at(start), at(end));
    return `${all.start}..${all.end}`;
  };
  // Google's end is the day after the last.
  expect(days("2026-12-07T09:00", "2026-12-07T10:00")).toBe(
    "2026-12-07..2026-12-08"
  );
  expect(days("2026-12-07T22:00", "2026-12-08T02:00")).toBe(
    "2026-12-07..2026-12-09"
  );
  // An end at midnight isn't on the day that starts then.
  expect(days("2026-12-07T22:00", "2026-12-08T00:00")).toBe(
    "2026-12-07..2026-12-08"
  );
  expect(days("2026-12-07T09:00", "2026-12-10T00:00")).toBe(
    "2026-12-07..2026-12-10"
  );
});

test("a bar carried into the hours starts at the slot it is dropped on, on the day under the finger", () => {
  const from = { day: Temporal.PlainDate.from("2026-12-07"), length: 60 };
  const change = { allDay: false, days: 2, lengthen: 0, minutes: 14 * 60 };
  const times = carriedTimes(from, change, "America/New_York");
  expect(times.start.toString()).toBe(
    "2026-12-09T14:00:00-05:00[America/New_York]"
  );
  expect(times.end.toPlainTime().toString()).toBe("15:00:00");
  // A task keeps its length.
  const task = carriedTimes({ ...from, length: 45 }, change, "UTC");
  expect(task.end.toPlainTime().toString()).toBe("14:45:00");
  // A block of the hours moves by the change.
  const start = Temporal.ZonedDateTime.from("2026-12-07T09:00[UTC]");
  const moved = carriedTimes(
    { end: start.add({ hours: 1 }), start, top: 9 * 60 },
    { ...change, days: 1, minutes: 30 },
    "UTC"
  );
  expect(moved.start.toPlainDateTime().toString()).toBe("2026-12-08T09:30:00");
});
