/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import type { GoogleEventWithSource } from "./atoms/google-data";
import type { DaySegment } from "./day-items";
import {
  dayItemsInOrder,
  googleEventsByDay,
  segmentEndMinutes,
  sleepSegmentsByDay,
  tasksByDay,
} from "./day-items";

const TIME_ZONE = "America/New_York";

function googleEvent(
  start: GoogleEventWithSource["event"]["start"],
  end: GoogleEventWithSource["event"]["end"]
): GoogleEventWithSource {
  return { accountId: "a", calendarId: "c", event: { end, id: "e", start } };
}

/** A timed event's parts, by day. */
function timedParts(start: string, end: string) {
  return googleEventsByDay(
    [googleEvent({ dateTime: start }, { dateTime: end })],
    [],
    TIME_ZONE
  ).timed;
}

/** Each day's parts as "HH:MM–HH:MM", by day. */
function parts(byDay: Map<string, DaySegment[]>) {
  return Object.fromEntries(
    [...byDay].map(([day, segments]) => [
      day,
      segments.map(
        ({ segmentEnd, segmentStart }) =>
          `${segmentStart.toPlainTime().toString().slice(0, 5)}–${segmentEnd.toPlainTime().toString().slice(0, 5)}`
      ),
    ])
  );
}

test("an overnight event is on both days, cut at midnight", () => {
  const timed = timedParts(
    "2026-12-02T22:00:00-05:00",
    "2026-12-03T01:30:00-05:00"
  );
  expect(parts(timed)).toEqual({
    "2026-12-02": ["22:00–00:00"],
    "2026-12-03": ["00:00–01:30"],
  });
  const [first] = timed.get("2026-12-02") ?? [];
  expect(first && segmentEndMinutes(first)).toBe(24 * 60);
});

test("grouping events again gives each day the same items", () => {
  const event = googleEvent(
    { dateTime: "2026-12-02T09:00:00-05:00" },
    { dateTime: "2026-12-02T10:00:00-05:00" }
  );
  const first = googleEventsByDay([event], [], TIME_ZONE).timed;
  // Paging loads another month: the same event comes in a new list.
  const again = googleEventsByDay([{ ...event }], [], TIME_ZONE).timed;
  const segment = first.get("2026-12-02")?.[0];
  expect(segment).toBeDefined();
  expect(again.get("2026-12-02")?.[0]).toBe(segment);
});

test("an event that ends at midnight is not on the next day", () => {
  const timed = timedParts(
    "2026-12-02T23:00:00-05:00",
    "2026-12-03T00:00:00-05:00"
  );
  expect([...timed.keys()]).toEqual(["2026-12-02"]);
});

test("a day whose midnight the clocks skip still ends at the next midnight", () => {
  // Cairo's clocks went from 24:00 on the 23rd to 01:00 on the 24th.
  const { timed } = googleEventsByDay(
    [
      googleEvent(
        { dateTime: "2026-04-24T22:00:00+03:00" },
        { dateTime: "2026-04-25T00:30:00+03:00" }
      ),
    ],
    [],
    "Africa/Cairo"
  );
  expect(parts(timed)).toEqual({
    "2026-04-24": ["22:00–00:00"],
    "2026-04-25": ["00:00–00:30"],
  });
});

test("a zero-length event at midnight is a point on its own day", () => {
  const timed = timedParts(
    "2026-12-03T00:00:00-05:00",
    "2026-12-03T00:00:00-05:00"
  );
  expect(parts(timed)).toEqual({ "2026-12-03": ["00:00–00:00"] });
});

test("an all-day event is on each day up to its exclusive end", () => {
  const { allDay, timed } = googleEventsByDay(
    [googleEvent({ date: "2026-12-11" }, { date: "2026-12-13" })],
    [],
    TIME_ZONE
  );
  expect([...allDay.keys()]).toEqual(["2026-12-11", "2026-12-12"]);
  expect(timed.size).toBe(0);
});

test("a timed task keeps its duration, a dated task without a time is all day, and an unscheduled one is left out", () => {
  const task = (fields: Partial<Task>) =>
    ({ blocks: [], status: "todo", ...fields }) as Task;
  const { allDay, timed } = tasksByDay(
    [
      task({
        durationMinutes: 5,
        startDate: Temporal.PlainDate.from("2026-12-02"),
        startTime: Temporal.PlainTime.from("09:00"),
      }),
      task({
        durationMinutes: 30,
        id: "done",
        startDate: Temporal.PlainDate.from("2026-12-02"),
        startTime: null,
        status: "done",
      }),
      task({
        durationMinutes: 30,
        id: "open",
        startDate: Temporal.PlainDate.from("2026-12-02"),
        startTime: null,
      }),
      task({ durationMinutes: 30, startDate: null, startTime: null }),
    ],
    TIME_ZONE
  );
  expect(parts(timed)).toEqual({ "2026-12-02": ["09:00–09:05"] });
  expect(
    allDay.get("2026-12-02")?.map((item) => `${item.task.id} ${item.date}`)
  ).toEqual(["open 2026-12-02", "done 2026-12-02"]);
  expect(allDay.size).toBe(1);
});

test("a task with blocks has a segment for each block, with the block", () => {
  const block = (id: string, day: string, done: boolean) => ({
    durationMinutes: 60,
    id,
    startDate: Temporal.PlainDate.from(day),
    startTime: Temporal.PlainTime.from("09:00"),
    done,
  });
  const { timed } = tasksByDay(
    [
      {
        blocks: [
          block("worked", "2026-12-02", true),
          block("planned", "2026-12-03", false),
        ],
        durationMinutes: 60,
        id: "report",
        startDate: Temporal.PlainDate.from("2026-12-03"),
        startTime: Temporal.PlainTime.from("09:00"),
        status: "todo",
      } as Task,
    ],
    TIME_ZONE
  );
  expect(parts(timed)).toEqual({
    "2026-12-02": ["09:00–10:00"],
    "2026-12-03": ["09:00–10:00"],
  });
  expect(
    [...timed.values()].flat().map((segment) => segment.block?.id)
  ).toEqual(["worked", "planned"]);
});

test("a night's sleep is on both of its days, and a nap on one", () => {
  const sleep = (id: string, startAt: string, endAt: string, nap: boolean) => ({
    date: Temporal.PlainDate.from("2026-12-02"),
    details: { asleepMinutes: null, nap },
    endAt: Temporal.Instant.from(endAt),
    id,
    kind: "sleep" as const,
    pluginId: "whoop" as const,
    startAt: Temporal.Instant.from(startAt),
    title: null,
  });
  const byDay = sleepSegmentsByDay(
    [
      sleep("night", "2026-12-02T03:50:00Z", "2026-12-02T11:20:00Z", false),
      sleep("nap", "2026-12-02T20:15:00Z", "2026-12-02T20:45:00Z", true),
    ],
    TIME_ZONE
  );
  expect(parts(byDay)).toEqual({
    "2026-12-01": ["22:50–00:00"],
    "2026-12-02": ["00:00–06:20", "15:15–15:45"],
  });
  expect(byDay.get("2026-12-02")?.map((part) => part.isNap)).toEqual([
    false,
    true,
  ]);
});

test("five minutes near midnight stay on one day when layout supplies the minimum height", () => {
  const task = {
    blocks: [] as Task["blocks"],
    durationMinutes: 5,
    startDate: Temporal.PlainDate.from("2026-12-02"),
    startTime: Temporal.PlainTime.from("23:50"),
    status: "todo",
  } as Task;
  const { timed } = tasksByDay([task], TIME_ZONE);
  expect(parts(timed)).toEqual({ "2026-12-02": ["23:50–23:55"] });
});

test("events keep their order when a save reorders the list", () => {
  const timed = googleEvent(
    { dateTime: "2026-12-02T09:00:00-05:00" },
    { dateTime: "2026-12-02T10:00:00-05:00" }
  );
  const allDay = googleEvent({ date: "2026-12-02" }, { date: "2026-12-03" });
  const withId = (item: GoogleEventWithSource, id: string) => ({
    ...item,
    event: { ...item.event, id },
  });
  const events = [
    withId(allDay, "a"),
    withId(allDay, "b"),
    withId(timed, "c"),
    withId(timed, "d"),
  ];
  const none = new Map();
  const ids = (listed: GoogleEventWithSource[]) =>
    dayItemsInOrder("2026-12-02", {
      ...googleEventsByDay(listed, [], TIME_ZONE),
      allDayTasks: none,
      tasks: none,
      workouts: none,
    }).map((row) => "source" in row.item && row.item.source.event.id);
  expect(ids(events)).toEqual(["a", "b", "c", "d"]);
  expect(ids(events.toReversed())).toEqual(["a", "b", "c", "d"]);
});
