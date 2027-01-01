/// <reference types="bun" />

import { expect, test } from "bun:test";
import { googleEventsByDay } from "@kompose/state/day-items";
import { blockStyle, columnsForDay, layoutBlocks } from "./event-position";

const date = "2026-12-15";
function event(id: string, start: string, end: string, day = date) {
  const at = (time: string) => ({ dateTime: `${day}T${time}:00Z` });
  return {
    accountId: "a",
    calendarId: "c",
    event: { id, start: at(start), end: at(end) },
  };
}

function eventRows(events: ReturnType<typeof event>[]) {
  const { timed } = googleEventsByDay(events, [], "UTC");
  return (timed.get(date) ?? []).map((item) => ({
    type: "event" as const,
    item,
  }));
}

function styleOf(
  block: ReturnType<typeof layoutBlocks>["visible"][number] | undefined,
  front: number
) {
  if (!block) {
    throw new Error("The block isn't drawn");
  }
  return blockStyle(block.layout, block.row.item, front);
}

test("the flight keeps its title and the badge takes no width from later meetings", () => {
  const rows = eventRows([
    event("0-flight", "07:00", "14:00"),
    ...["a", "b", "c", "d", "e"].map((id) => event(id, "09:00", "10:00")),
  ]);
  const { visible, overflow } = layoutBlocks(rows, 4);
  expect(styleOf(visible[0], 7)).toMatchObject({
    top: 560,
    height: 560,
    width: "calc((100% - 0px) * 1 - 2px)",
  });
  expect(visible).toHaveLength(5);
  expect(overflow[0]?.rows.map(({ row }) => row)).toEqual(rows.slice(5));
  const last = visible[4];
  expect(last?.layout.stackDepth).toBe(1);
  const without = layoutBlocks(rows.slice(0, 5), 4).visible[4];
  expect(styleOf(last, 7).width).toBe(styleOf(without, 6).width);
  expect(layoutBlocks(rows, 2).overflow[0]?.rows.map(({ row }) => row)).toEqual(
    rows.slice(3)
  );
});

test("narrow days reduce the number of simultaneous starts", () => {
  expect([48, 84, 115, 154, 400].map(columnsForDay)).toEqual([1, 2, 3, 4, 4]);
});

test("a five-minute item stays in overflow if the first free lane is at its end", () => {
  const rows = eventRows([
    event("busy", "09:00", "09:15"),
    event("short", "09:10", "09:15"),
  ]);
  const { visible, overflow } = layoutBlocks(rows, 1);
  expect(visible).toHaveLength(1);
  expect(overflow[0]?.rows.map(({ row }) => row)).toEqual(rows.slice(1));
});

test("a covered meeting stays in overflow and appears when its lane frees up", () => {
  const rows = eventRows([
    event("busy", "09:00", "09:30"),
    event("later", "09:05", "10:30"),
  ]);
  const { visible, overflow } = layoutBlocks(rows, 1);
  expect(overflow[0]).toMatchObject({ start: 545, end: 570 });
  expect(overflow[0]?.rows.map(({ row }) => row)).toEqual(rows.slice(1));
  expect(visible[1]).toMatchObject({ row: rows[1], start: 570 });
});

test("touching overflow targets share a button that fits above midnight", () => {
  const rows = eventRows([
    event("busy", "23:45", "23:59"),
    event("late", "23:45", "23:59"),
    event("later", "23:55", "23:59"),
  ]);
  const { overflow } = layoutBlocks(rows, 1);
  expect(overflow.map((group) => [group.start, group.rows.length])).toEqual([
    [1425, 2],
  ]);
  const firstAndLast = rows.filter((_, index) => index !== 1);
  expect(layoutBlocks(firstAndLast, 1).overflow[0]?.start).toBe(1425);
});

test("visible and overflow editors follow a reschedule across days without moving their anchors", () => {
  const meetings = (day: string) =>
    googleEventsByDay(
      ["a", "b", "c", "d", "e"].map((id) => event(id, "09:00", "11:00", day)),
      [],
      "UTC"
    );
  const pinned = (meetings(date).timed.get(date) ?? []).map((item) => ({
    type: "event" as const,
    item,
  }));
  const tomorrow = "2026-12-16";
  const { visible, overflow } = layoutBlocks(pinned, 4, meetings(tomorrow));
  expect(visible[0]?.row.item.start.toPlainDate().toString()).toBe(tomorrow);
  expect(visible[0]?.row.item.segmentStart).toBe(pinned[0]?.item.segmentStart);
  expect(overflow[0]?.rows[0]?.row.item.start.toPlainDate().toString()).toBe(
    tomorrow
  );
});

test("an editor follows its event when it becomes all day elsewhere", () => {
  const { timed } = googleEventsByDay(
    [event("a", "09:00", "11:00")],
    [],
    "UTC"
  );
  const pinned = (timed.get(date) ?? []).map((item) => ({
    type: "event" as const,
    item,
  }));
  const allDay = {
    ...event("a", "", ""),
    event: { id: "a", start: { date }, end: { date: "2026-12-16" } },
  };
  const { visible } = layoutBlocks(
    pinned,
    4,
    googleEventsByDay([allDay], [], "UTC")
  );
  expect(visible[0]?.row.item).toMatchObject({
    segmentStart: pinned[0]?.item.segmentStart,
    source: { event: allDay.event },
  });
});
