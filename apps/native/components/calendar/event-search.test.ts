/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { searchRows } from "./event-search";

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

/** The rows as text: a day's date, "Earlier", or an event's id. */
function rows(events: object[]) {
  return searchRows({
    calendars: [],
    events: events.map((event) => ({
      accountId: "a",
      calendarId: "c",
      event,
    })) as Found,
    timeZone: TIME_ZONE,
    today,
  }).map((row) => {
    if (row.type === "day") {
      return row.day.toString();
    }
    return row.type === "earlier" ? "Earlier" : row.item.source.event.id;
  });
}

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
