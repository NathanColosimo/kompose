import { expect, test } from "bun:test";
import { changesFromEvent, eventsWithChanges } from "./event-changes";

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

const newYork = "America/New_York";
/** A date, from and to those hours in New York. */
const meeting = (date: string, from = "09:00", to = "09:30") => {
  const offset = date < "2026-11-01" ? "-04:00" : "-05:00";
  return {
    end: { dateTime: `${date}T${to}:00${offset}`, timeZone: newYork },
    start: { dateTime: `${date}T${from}:00${offset}`, timeZone: newYork },
  };
};
const day = (id: string, date: string) => ({
  ...meeting(date),
  id,
  originalStartTime: meeting(date).start,
  recurringEventId: "series",
  summary: "Standup",
});
// The clocks change on the Sunday before the first Monday.
const friday = day("friday", "2026-10-30");
const monday = day("monday", "2026-11-02");
const movedDay = {
  ...day("moved", "2026-11-03"),
  ...meeting("2026-11-03", "13:00", "13:30"),
};
const renamedDay = { ...day("renamed", "2026-11-04"), summary: "Demo" };
const thursday = day("thursday", "2026-11-05");
const alone = { ...meeting("2026-11-05"), id: "alone", summary: "Standup" };
const week = [friday, monday, movedDay, renamedDay, thursday, alone];

test("a new time shows on the days of the series it's saved for", () => {
  const at = (date: string) => meeting(date, "10:00", "10:45");
  const changes = at("2026-11-02");
  const all = eventsWithChanges(week, monday, changes, "all");
  // The day that was moved on its own keeps its time.
  expect(all).toEqual([
    { ...friday, ...at("2026-10-30") },
    { ...monday, ...at("2026-11-02") },
    { ...renamedDay, ...at("2026-11-04") },
    { ...thursday, ...at("2026-11-05") },
  ]);
  expect(eventsWithChanges(week, monday, changes, "following")).toEqual(
    all.slice(1)
  );
  expect(eventsWithChanges(week, monday, changes, "this")).toEqual([
    { ...monday, ...changes },
  ]);
});

test("the days that were changed on their own go by the series", () => {
  const series = {
    ...meeting("2026-10-30"),
    id: "series",
    recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"],
    summary: "Standup",
  };
  const at = (date: string) => meeting(date, "10:00", "10:45");
  // From one day on is a new series, without them.
  const from = at("2026-11-02");
  expect(eventsWithChanges(week, monday, from, "following", series)).toEqual([
    { ...monday, ...at("2026-11-02") },
    { ...movedDay, ...at("2026-11-03") },
    { ...renamedDay, ...at("2026-11-04"), summary: "Standup" },
    { ...thursday, ...at("2026-11-05") },
  ]);
  // The rest goes along with one of them.
  const all = eventsWithChanges(
    week,
    movedDay,
    at("2026-11-03"),
    "all",
    series
  );
  expect(all.map(({ id }) => id)).toEqual(
    [friday, monday, movedDay, renamedDay, thursday].map(({ id }) => id)
  );
});

test("a new title leaves each day's time, and a day's own title", () => {
  const changes = { summary: "Daily" };
  expect(eventsWithChanges(week, monday, changes, "all")).toEqual(
    [friday, monday, movedDay, thursday].map((event) => ({
      ...event,
      ...changes,
    }))
  );
});

test("a series on other days shows only the event that was changed", () => {
  for (const changes of [
    meeting("2026-11-06"),
    { recurrence: ["RRULE:FREQ=WEEKLY"] },
  ]) {
    expect(eventsWithChanges(week, monday, changes, "following")).toEqual([
      { ...monday, ...changes },
    ]);
  }
});
