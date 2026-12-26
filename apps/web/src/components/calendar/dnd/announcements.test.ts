import { expect, test } from "bun:test";
import type { DragOverEvent } from "@dnd-kit/core";
import { Temporal } from "temporal-polyfill";
import { calendarAnnouncements } from "./announcements";

const over = (data: object) =>
  calendarAnnouncements.onDragOver({
    active: { data: { current: data }, id: "a" },
    over: {
      data: { current: { date: Temporal.PlainDate.from("2026-12-25") } },
    },
  } as unknown as DragOverEvent);

test("a drag goes on after its item has left the page", () => {
  expect(over({ event: { summary: "Standup" }, type: "google-event" })).toBe(
    "Standup, Friday, December 25"
  );
  // What dnd-kit hands out once a key has turned the days.
  expect(over({})).toBeUndefined();
});
