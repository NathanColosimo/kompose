/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { googleEventsByDay } from "./day-items";
import type { SearchRow } from "./event-search";
import {
  comingRows,
  eventsFound,
  foundBy,
  loadedMatches,
  searchRows,
} from "./event-search";

const TIME_ZONE = "America/New_York";
const today = Temporal.PlainDate.from("2026-12-02");

type Found = Parameters<typeof searchRows>[0]["events"];

function allDay(id: string, start: string, end: string) {
  return { end: { date: end }, id, start: { date: start } };
}

function timed(id: string, start: string, end: string) {
  return {
    end: { dateTime: `${end}:00-05:00` },
    id,
    start: { dateTime: `${start}:00-05:00` },
  };
}

const sources = (events: object[]) =>
  events.map((event) => ({ accountId: "a", calendarId: "c", event })) as Found;

/** Rows as text: a day's date, "Earlier", or an event's id. */
const asText = (list: SearchRow[]) =>
  list.map((row) => {
    if (row.type === "day") {
      return row.day.toString();
    }
    return row.type === "earlier" ? "Earlier" : row.item.source.event.id;
  });

const rowsOf = (events: object[]) =>
  searchRows({
    calendars: [],
    events: sources(events),
    timeZone: TIME_ZONE,
    today,
  });

const rows = (events: object[]) => asText(rowsOf(events));

test("what is to come is listed soonest first, under the day it starts on", () => {
  expect(
    rows([
      timed("next-week", "2026-12-09T15:00", "2026-12-09T16:00"),
      timed("this-evening", "2026-12-02T18:00", "2026-12-02T19:00"),
      allDay("today", "2026-12-02", "2026-12-03"),
    ])
  ).toEqual(["2026-12-02", "today", "this-evening", "2026-12-09", "next-week"]);
});

test("what is over comes after, under Earlier, the latest first", () => {
  expect(
    rows([
      timed("last-month", "2026-11-03T09:00", "2026-11-03T10:00"),
      timed("yesterday", "2026-12-01T09:00", "2026-12-01T10:00"),
      timed("tomorrow", "2026-12-03T09:00", "2026-12-03T10:00"),
    ])
  ).toEqual([
    "2026-12-03",
    "tomorrow",
    "Earlier",
    "2026-12-01",
    "yesterday",
    "2026-11-03",
    "last-month",
  ]);
});

test("only past events need no list above Earlier", () => {
  expect(
    rows([timed("yesterday", "2026-12-01T09:00", "2026-12-01T10:00")])
  ).toEqual(["Earlier", "2026-12-01", "yesterday"]);
});

test("an event over several days is one row, on the day it starts", () => {
  expect(rows([allDay("trip", "2026-12-04", "2026-12-07")])).toEqual([
    "2026-12-04",
    "trip",
  ]);
});

test("an event still under way is not Earlier", () => {
  expect(
    rows([
      allDay("trip", "2026-11-30", "2026-12-04"),
      timed("overnight", "2026-12-01T22:00", "2026-12-02T02:00"),
      // Its last day was yesterday.
      allDay("over", "2026-11-30", "2026-12-02"),
    ])
  ).toEqual([
    "2026-11-30",
    "trip",
    "2026-12-01",
    "overnight",
    "Earlier",
    "2026-11-30",
    "over",
  ]);
});

const summit = {
  description:
    "Agenda and pre-reads are in the shared folder.\n\nBring a laptop. Lunch is on the 7th floor.",
  location: " Grand Ballroom C, 1535 Broadway ",
  summary: "Strategy summit",
};

test("text only in the notes brings their line, from a few words before it", () => {
  expect(foundBy(summit, "laptop")).toEqual({
    notes: "…shared folder. Bring a laptop. Lunch is on the 7th floor.",
    place: null,
  });
  // Near the start, the notes begin the line.
  expect(foundBy(summit, "pre-reads").notes).toBe(
    "Agenda and pre-reads are in the shared folder. Bring a laptop. Lunch is on the 7th floor."
  );
});

test("text the title lacks brings the place it is in, from a few words before it", () => {
  expect(foundBy(summit, "ballroom")).toEqual({
    notes: null,
    place: "Grand Ballroom C, 1535 Broadway",
  });
  const hotel = "New York Marriott Marquis, Grand Ballroom C, 1535 Broadway";
  expect(foundBy({ ...summit, location: hotel }, "room").place).toBe(
    "…Marquis, Grand Ballroom C, 1535 Broadway"
  );
});

test("text the title has brings nothing more, wherever else it is", () => {
  const found = foundBy({ ...summit, location: "Summit room" }, "summit");
  expect(found).toEqual({ notes: null, place: null });
  expect(foundBy({}, "summit")).toEqual({ notes: null, place: null });
});

test("words in different texts bring the line with what the title lacks", () => {
  expect(foundBy(summit, "broadway strategy")).toEqual({
    notes: null,
    place: "Grand Ballroom C, 1535 Broadway",
  });
  expect(foundBy(summit, "laptop summit").notes).toBe(
    "…shared folder. Bring a laptop. Lunch is on the 7th floor."
  );
});

/** The rows before anything is typed, at 1 PM on `today`. */
const coming = (events: object[]) =>
  asText(
    comingRows({
      ...googleEventsByDay(sources(events), [], TIME_ZONE),
      now: Temporal.ZonedDateTime.from(`2026-12-02T13:00[${TIME_ZONE}]`),
      today,
    })
  );

test("before anything is typed, the coming days' events are listed under their days", () => {
  expect(
    coming([
      timed("next-week", "2026-12-09T15:00", "2026-12-09T16:00"),
      timed("this-evening", "2026-12-02T18:00", "2026-12-02T19:00"),
      timed("this-morning", "2026-12-02T09:00", "2026-12-02T10:00"),
      timed("yesterday", "2026-12-01T09:00", "2026-12-01T10:00"),
      timed("in-a-month", "2027-01-02T09:00", "2027-01-02T10:00"),
    ])
  ).toEqual(["2026-12-02", "this-evening", "2026-12-09", "next-week"]);
});

test("what began before today and is still on is listed under today", () => {
  expect(
    coming([
      allDay("trip", "2026-12-01", "2026-12-04"),
      timed("overnight", "2026-12-01T22:00", "2026-12-02T14:00"),
    ])
  ).toEqual(["2026-12-02", "trip", "overnight"]);
});

test("notes are searched and shown without their HTML", () => {
  const event = {
    description:
      '<p>Q&amp;A with&nbsp;<b>Sam</b> &lt;sam@example.com&gt;</p><a href="https://example.com" target="_blank">Agenda</a>',
    summary: "Budget call",
  };
  expect(foundBy(event, "q&a").notes).toBe(
    "Q&A with Sam <sam@example.com> Agenda"
  );
  expect(foundBy(event, "target").notes).toBeNull();
  const listed = rowsOf([
    { ...allDay("a", "2026-12-04", "2026-12-05"), ...event },
  ]);
  expect(eventsFound(listed, "agenda")).toHaveLength(1);
  expect(eventsFound(listed, "target")).toEqual([]);
  // Plain notes can have an address in the same brackets.
  const plain = { description: "Ask Sam <sam@example.com>" };
  expect(foundBy(plain, "sam@").notes).toBe("Ask Sam <sam@example.com>");
});

test("a repeating event is found once, at its next time", () => {
  const gym = (day: string) => ({
    ...timed(`gym-${day}`, `${day}T07:00`, `${day}T08:00`),
    description: "Bring the blue towel",
    recurringEventId: "gym",
    summary: "Gym",
  });
  const swim = {
    ...timed("swim", "2027-02-01T07:00", "2027-02-01T08:00"),
    summary: "Swim, with a towel",
  };
  const next = rowsOf([
    gym("2026-12-03"),
    gym("2026-12-07"),
    timed("standup", "2026-12-03T09:00", "2026-12-03T10:00"),
  ]);
  const searched = rowsOf([swim, gym("2026-12-01"), gym("2026-12-03")]);
  expect(asText(eventsFound([...next, ...searched], "TOWEL"))).toEqual([
    "swim",
    "gym-2026-12-03",
  ]);
});

test("events are found by the rule for tasks: every word, the best match first", () => {
  const listed = rowsOf(
    [
      { description: "Café plans", id: "notes", summary: "Trip" },
      { id: "inside", summary: "Floorplans of the cafe" },
      { id: "title", summary: "Plan the café" },
      { id: "one word", summary: "Plan" },
    ].map((event) => ({
      ...allDay(event.id, "2026-12-04", "2026-12-05"),
      ...event,
    }))
  );
  expect(asText(eventsFound(listed, "cafe plan"))).toEqual([
    "title",
    "inside",
    "notes",
  ]);
});

test("until the server answers, what is loaded is searched, each event once", () => {
  const event = (id: string, summary: string) => ({
    ...allDay(id, "2026-12-04", "2026-12-05"),
    summary,
  });
  const lastAnswer = sources([
    event("both", "Gym with Sam"),
    event("answered", "Gym"),
    event("other", "Garden"),
  ]);
  const loaded = rowsOf([event("both", "Gym with Sam"), event("late", "Gym")]);
  expect(
    loadedMatches(lastAnswer, loaded, "gym").map(({ event: { id } }) => id)
  ).toEqual(["both", "answered", "late"]);
});
