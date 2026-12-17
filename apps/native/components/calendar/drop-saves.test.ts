/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import { carriedSegment, INTO_TRAY } from "./block-drag";
import { blockDropFields, eventDropTimes, taskDropFields } from "./drop-saves";

const ZONE = "America/New_York";
const at = (time: string) =>
  Temporal.PlainDateTime.from(time).toZonedDateTime(ZONE);
const day = (date: string) => Temporal.PlainDate.from(date);

function timedEvent(start: string, end: string) {
  const event = {
    end: { dateTime: at(end).toInstant().toString(), timeZone: ZONE },
    id: "e",
    start: { dateTime: at(start).toInstant().toString(), timeZone: ZONE },
  } as GoogleEvent;
  return { event, was: { end: at(end), start: at(start) } };
}

function allDayEvent(start: string, end: string) {
  return { end: { date: end }, id: "e", start: { date: start } } as GoogleEvent;
}

/** A half-hour task's block at 4 PM. */
const taskBlock = {
  end: at("2026-12-08T16:30"),
  segmentStart: at("2026-12-08T16:00"),
  start: at("2026-12-08T16:00"),
};

const intoRow = (days: number) => ({
  allDay: true,
  days,
  lengthen: 0,
  minutes: 0,
});
const intoHours = (days: number, minutes: number) => ({
  allDay: false,
  days,
  lengthen: 0,
  minutes,
});

test("a timed event carried into the all-day row is all day on the day under the finger", () => {
  const { event, was } = timedEvent("2026-12-08T16:00", "2026-12-08T17:00");
  expect(eventDropTimes(event, was, intoRow(0), ZONE)).toEqual({
    dateMoved: false,
    end: { date: "2026-12-09", timeZone: ZONE },
    start: { date: "2026-12-08", timeZone: ZONE },
  });
  expect(eventDropTimes(event, was, intoRow(1), ZONE)).toMatchObject({
    dateMoved: true,
    end: { date: "2026-12-10" },
    start: { date: "2026-12-09" },
  });
});

test("a timed event over several days is all day over the same days, and one ending at midnight isn't on the next", () => {
  const overnight = timedEvent("2026-12-08T22:00", "2026-12-10T01:00");
  expect(
    eventDropTimes(overnight.event, overnight.was, intoRow(1), ZONE)
  ).toMatchObject({
    end: { date: "2026-12-12" },
    start: { date: "2026-12-09" },
  });
  const toMidnight = timedEvent("2026-12-08T22:00", "2026-12-09T00:00");
  expect(
    eventDropTimes(toMidnight.event, toMidnight.was, intoRow(0), ZONE)
  ).toMatchObject({
    end: { date: "2026-12-09" },
    start: { date: "2026-12-08" },
  });
});

test("an all-day event carried into the hours is an hour long, at the slot it is dropped on", () => {
  const event = allDayEvent("2026-12-08", "2026-12-09");
  const dropped = eventDropTimes(
    event,
    { date: day("2026-12-08") },
    intoHours(1, 14 * 60),
    ZONE
  );
  expect(dropped).toEqual({
    dateMoved: true,
    end: {
      dateTime: at("2026-12-09T15:00").toInstant().toString(),
      timeZone: ZONE,
    },
    start: {
      dateTime: at("2026-12-09T14:00").toInstant().toString(),
      timeZone: ZONE,
    },
  });
});

test("an all-day event over several days carried into the hours starts on the day it is dropped on", () => {
  const event = allDayEvent("2026-12-08", "2026-12-11");
  // Taken by its second day and dropped on that day at 2 PM.
  const dropped = eventDropTimes(
    event,
    { date: day("2026-12-09") },
    intoHours(0, 14 * 60),
    ZONE
  );
  expect(dropped.dateMoved).toBe(true);
  expect(dropped.start.dateTime).toBe(
    at("2026-12-09T14:00").toInstant().toString()
  );
  expect(dropped.end.dateTime).toBe(
    at("2026-12-09T15:00").toInstant().toString()
  );
});

test("an all-day event carried along the row keeps its days", () => {
  const event = allDayEvent("2026-12-08", "2026-12-11");
  expect(
    eventDropTimes(event, { date: day("2026-12-09") }, intoRow(2), ZONE)
  ).toEqual({
    dateMoved: true,
    end: { date: "2026-12-13" },
    start: { date: "2026-12-10" },
  });
});

test("a task carried into the all-day row keeps the day under the finger and loses its time", () => {
  expect(taskDropFields(taskBlock, intoRow(1), ZONE)).toEqual({
    startDate: day("2026-12-09"),
    startTime: null,
  });
});

test("a task carried into the tray loses its day and its time", () => {
  expect(taskDropFields(taskBlock, INTO_TRAY, ZONE)).toEqual({
    startDate: null,
    startTime: null,
  });
  expect(taskDropFields({ date: day("2026-12-08") }, INTO_TRAY, ZONE)).toEqual({
    startDate: null,
    startTime: null,
  });
});

test("a task carried out of the all-day row gets the time it is dropped at and keeps its length", () => {
  expect(
    taskDropFields({ date: day("2026-12-08") }, intoHours(0, 14 * 60), ZONE)
  ).toEqual({
    startDate: day("2026-12-08"),
    startTime: Temporal.PlainTime.from("14:00"),
  });
});

test("a task moved in the hours saves its start, and one with a dragged end its length", () => {
  expect(taskDropFields(taskBlock, intoHours(0, -60), ZONE)).toEqual({
    startDate: day("2026-12-08"),
    startTime: Temporal.PlainTime.from("15:00"),
  });
  expect(
    taskDropFields(
      taskBlock,
      { allDay: false, days: 0, lengthen: 30, minutes: 0 },
      ZONE
    )
  ).toEqual({ durationMinutes: 60 });
});

test("crossing the spring gap lands on the chosen clock slot", () => {
  const { event, was } = timedEvent("2026-03-08T01:00", "2026-03-08T01:45");
  const by = intoHours(0, 150);
  const task = taskDropFields({ ...was, segmentStart: was.start }, by, ZONE);
  expect(task.startTime?.toString()).toBe("03:30:00");
  expect(eventDropTimes(event, was, by, ZONE)).toMatchObject({
    start: { dateTime: "2026-03-08T07:30:00Z" },
    end: { dateTime: "2026-03-08T08:15:00Z" },
  });
});

test("a dragged overnight tail shows all the time moved past midnight", () => {
  const { was } = timedEvent("2026-03-09T23:00", "2026-03-10T02:00");
  const tail = { ...was, segmentStart: was.end.startOfDay() };
  const moved = carriedSegment(tail, intoHours(0, 120), ZONE, "ignore");
  expect(moved?.segmentStart.hour).toBe(1);
  expect(moved?.segmentEnd.hour).toBe(4);
});

test("a skipped-hour drop cannot carry the original tail onto a different day", () => {
  const { was } = timedEvent("2026-03-08T03:30", "2026-03-10T00:00");
  const tail = { ...was, segmentStart: at("2026-03-09T00:00") };
  const by = intoHours(-1, 23 * 60);
  expect(carriedSegment(tail, by, ZONE, "prefer")).toBeNull();
});

test("a split task's block moves and resizes in the hours, and goes back from the all-day row or the tray", () => {
  expect(blockDropFields(taskBlock, intoHours(1, 60))).toEqual({
    startDate: day("2026-12-09"),
    startTime: Temporal.PlainTime.from("17:00"),
  });
  expect(
    blockDropFields(taskBlock, {
      allDay: false,
      days: 0,
      lengthen: 30,
      minutes: 0,
    })
  ).toEqual({ durationMinutes: 60 });
  expect(blockDropFields(taskBlock, intoRow(0))).toBeNull();
  expect(blockDropFields(taskBlock, INTO_TRAY)).toBeNull();
});
