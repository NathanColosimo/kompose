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
  const changed = { ...time, colorId: "", recurrence: [] };
  expect(changesFromEvent(changed, "all", standup)).toEqual({ colorId: null });
  expect(changesFromEvent({ ...changed, ...later }, "all", standup)).toEqual({
    ...later,
    colorId: null,
  });
});

const inZone = (timeZone: string, { end, start } = time) => ({
  end: { ...end, timeZone },
  start: { ...start, timeZone },
});

test("a new repeat from an older app brings the zone its days are in", () => {
  const recurrence = ["RRULE:FREQ=WEEKLY;BYDAY=MO"];
  const weekly = { ...inZone("America/New_York"), recurrence };
  // One event can have no zone, or UTC.
  for (const event of [standup, { ...standup, ...inZone("UTC") }]) {
    expect(changesFromEvent(weekly, "this", event)).toMatchObject(weekly);
  }
  // Its own zone is the one the editor showed the days in.
  const abroad = { ...standup, ...inZone("America/Los_Angeles") };
  expect(changesFromEvent(weekly, "this", abroad)).not.toHaveProperty("start");
  expect(
    changesFromEvent(
      { ...weekly, ...inZone("America/New_York", later) },
      "this",
      abroad
    )
  ).toMatchObject({ ...inZone("America/Los_Angeles", later), recurrence });
});

test("a zone from an older app alone isn't a new time", () => {
  const renamed = { ...inZone("America/New_York"), summary: "Sync" };
  expect(changesFromEvent(renamed, "this", standup)).not.toHaveProperty(
    "start"
  );
  // Set on a meeting that was moved, it would move the series there.
  const series = { ...standup, ...inZone("America/Los_Angeles") };
  const recurrence = ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE"];
  expect(changesFromEvent({ ...renamed, recurrence }, "all", series)).toEqual({
    recurrence,
    summary: "Sync",
  });
});

test("a new time from an older app stays in the series' own zone", () => {
  const series = { ...standup, ...inZone("America/Los_Angeles") };
  expect(
    changesFromEvent(inZone("America/New_York", later), "all", series)
  ).toEqual(inZone("America/Los_Angeles", later));
});
