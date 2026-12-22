/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { ClientRect, CollisionDetection } from "@dnd-kit/core";
import { Temporal } from "temporal-polyfill";
import {
  calendarCollisionDetection,
  getDropSlot,
  slotDateTime,
} from "./day-column-slots";

type Args = Parameters<CollisionDetection>[0];

const rect = (left: number, top: number, width: number, height: number) =>
  ({
    bottom: top + height,
    height,
    left,
    right: left + width,
    top,
    width,
  }) satisfies ClientRect;

/** A list, the hour labels, then Monday and Tuesday scrolled to 5 AM (80px an hour). */
const TARGETS = [
  { data: {}, id: "list", rect: rect(48, 88, 268, 812) },
  { data: { type: "all-day" }, id: "all-day", rect: rect(380, 60, 300, 28) },
  ...["2026-11-09", "2026-11-10"].map((day, index) => ({
    data: {
      date: Temporal.PlainDate.from(day),
      timeZone: "UTC",
      type: "day-column",
    },
    id: day,
    rect: rect(380 + index * 150, -300, 150, 1920),
  })),
];

function drop(
  data: object,
  dragged: ClientRect,
  pointer: { x: number; y: number },
  outOfView?: string
) {
  const collisions = calendarCollisionDetection({
    active: { data: { current: data } },
    collisionRect: dragged,
    droppableContainers: TARGETS.map((target) => ({
      data: { current: target.data },
      id: target.id,
      node: { current: { closest: () => target.id === outOfView } },
    })),
    droppableRects: new Map(TARGETS.map((target) => [target.id, target.rect])),
    pointerCoordinates: pointer,
  } as unknown as Args);
  const slot = getDropSlot(collisions);
  return slot
    ? slotDateTime(slot).toPlainDateTime().toString({ smallestUnit: "minute" })
    : collisions[0]?.id;
}

const block = { grabOffsetMinutes: 0, type: "task" };
const row = { isRow: true, type: "task" };
const dayTask = { type: "task" };

test("a block in a day's right-hand lane stays in that day", () => {
  // Monday 11 AM, taken by its middle and moved 40px down.
  expect(drop(block, rect(455, 620, 192, 42), { x: 490, y: 650 })).toBe(
    "2026-11-09T11:30"
  );
});

test("a small slip up or down keeps a block's time", () => {
  for (const slip of [-9, 0, 9]) {
    expect(
      drop(block, rect(530, 580 + slip, 192, 42), { x: 590, y: 600 + slip })
    ).toBe("2026-11-10T11:00");
  }
});

test("a dragged edge goes to the nearest slot line, up or down", () => {
  // Monday's 11 AM line is at 580. A grip reaches 4px past its edge. An end
  // takes in the slot it's on.
  const slots = (direction: string, top: number) =>
    [-12, -9, 9, 12].map((slip) =>
      drop({ direction }, rect(382, top + slip, 146, 12), { x: 400, y: 580 })
    );
  expect(slots("start", 576)).toEqual([
    "2026-11-09T10:45",
    "2026-11-09T11:00",
    "2026-11-09T11:00",
    "2026-11-09T11:15",
  ]);
  expect(slots("end", 572)).toEqual([
    "2026-11-09T10:30",
    "2026-11-09T10:45",
    "2026-11-09T10:45",
    "2026-11-09T11:00",
  ]);
});

test("a task with no place in the hours lands on the slot under the pointer", () => {
  for (const task of [row, dayTask]) {
    expect(drop(task, rect(300, 570, 192, 26), { x: 540, y: 585 })).toBe(
      "2026-11-10T11:00"
    );
  }
});

test("only what the pointer is over, or a column beside it, is a target", () => {
  const card = rect(100, 580, 192, 42);
  expect(drop(block, card, { x: 200, y: 600 })).toBe("list");
  // The hour labels are the first day's; the icon rail is nothing.
  expect(drop(block, card, { x: 340, y: 600 })).toBe("2026-11-09T11:00");
  expect(drop(block, card, { x: 20, y: 600 })).toBeUndefined();
});

test("a day out of view, beside a phone's day, takes no drop", () => {
  const pointer = { x: 520, y: 600 };
  const card = rect(500, 580, 192, 42);
  expect(drop(block, card, pointer)).toBe("2026-11-09T11:00");
  expect(drop(block, card, pointer, "2026-11-09")).toBe("2026-11-10T11:00");
});

test("the list takes a task from the calendar, and the all-day row anything", () => {
  const card = rect(100, 580, 192, 42);
  const event = { grabOffsetMinutes: 0, type: "google-event" };
  expect(drop(dayTask, card, { x: 200, y: 600 })).toBe("list");
  expect(drop(row, card, { x: 200, y: 600 })).toBeUndefined();
  expect(drop(event, card, { x: 200, y: 600 })).toBeUndefined();
  for (const item of [block, dayTask, row, event]) {
    expect(drop(item, card, { x: 500, y: 70 })).toBe("all-day");
    // Over a day's name, not a time hidden behind it.
    expect(drop(item, card, { x: 500, y: 40 })).toBeUndefined();
  }
});
