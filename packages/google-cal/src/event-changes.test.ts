import { expect, test } from "bun:test";
import { changesFromEvent } from "./event-changes";

const standup = {
  colorId: "5",
  description: "Agenda",
  end: { dateTime: "2026-12-14T09:30:00-05:00" },
  id: "standup",
  location: "Room 1",
  start: { dateTime: "2026-12-14T09:00:00-05:00" },
  summary: "Standup",
};
// The same time, as an app writes it.
const time = {
  end: { dateTime: "2026-12-14T14:30:00Z" },
  start: { dateTime: "2026-12-14T14:00:00Z" },
};
const later = { ...time, end: { dateTime: "2026-12-14T15:00:00Z" } };

test("what an older app leaves out of one event was cleared", () => {
  const whole = { ...time, attendees: [], description: "", summary: "Sync" };
  expect(changesFromEvent(whole, "this", standup)).toEqual({
    colorId: null,
    description: null,
    location: null,
    summary: "Sync",
  });
  expect(
    changesFromEvent({ ...whole, ...later }, "this", standup)
  ).toMatchObject(later);
});

test("what an older app leaves out of a series stays as it is", () => {
  const changed = { ...time, colorId: "" };
  expect(changesFromEvent(changed, "all", standup)).toEqual({ colorId: null });
  expect(changesFromEvent({ ...changed, ...later }, "all", standup)).toEqual({
    ...later,
    colorId: null,
  });
});
