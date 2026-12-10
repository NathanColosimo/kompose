/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { resolveFields } from "@kompose/task-parser/fields";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { parseMarkup } from "@kompose/task-parser/spans";
import { Temporal } from "temporal-polyfill";
import { temporalToPickerDate } from "@/lib/temporal-utils";
import type { WhenEdits, WhenValues } from "./event-title-reading";
import { readWhen, whenChanged } from "./event-title-reading";

const timeZone = "America/New_York";
// A Wednesday.
const now = Temporal.ZonedDateTime.from(
  "2026-12-02T09:00:00-05:00[America/New_York]"
);
const day = (date: string) =>
  temporalToPickerDate(Temporal.PlainDate.from(date));

// The slot clicked: 3:00 to 3:30 today.
const slot: WhenValues = {
  allDay: false,
  endDate: day("2026-12-02"),
  endMoment: "2026-12-02T15:30:00-05:00[America/New_York]",
  endTime: "15:30",
  recurrence: [],
  startDate: day("2026-12-02"),
  startMoment: "2026-12-02T15:00:00-05:00[America/New_York]",
  startTime: "15:00",
};

function shown(values: WhenValues) {
  const date = (value: Date | null) =>
    value && Temporal.PlainDate.from(value.toISOString().slice(0, 10));
  return {
    allDay: values.allDay,
    end: `${date(values.endDate)} ${values.endTime}`,
    repeat: values.recurrence,
    start: `${date(values.startDate)} ${values.startTime}`,
  };
}

function reading(marked: string, edits: WhenEdits = {}) {
  const { spans, text } = parseMarkup(marked);
  const read: ParsedTask = {
    ...resolveFields({ now, spans, text }),
    spans,
    tags: [],
  };
  const { title, values } = readWhen({
    base: slot,
    edits,
    read,
    text,
    timeZone,
  });
  return { ...shown(values), moments: values.startMoment, title };
}

describe("readWhen", () => {
  test("moves the slot to the day and time typed, and keeps the rest as the title", () => {
    expect(reading("[T:Lunch with Ana] [S:Friday 1pm] [M:45m]")).toEqual({
      allDay: false,
      end: "2026-12-04 13:45",
      moments: undefined,
      repeat: [],
      start: "2026-12-04 13:00",
      title: "Lunch with Ana",
    });
  });

  test("an all-day reading keeps the slot's times for turning all day off", () => {
    expect(reading("[T:Offsite] [S:tomorrow all day]")).toMatchObject({
      allDay: true,
      end: "2026-12-03 15:30",
      start: "2026-12-03 15:00",
      title: "Offsite",
    });
  });

  test("a range of days is all day, through its last day", () => {
    expect(reading("[T:Ski trip] [S:dec 19-21]")).toMatchObject({
      allDay: true,
      end: "2026-12-21 15:30",
      start: "2026-12-19 15:00",
      title: "Ski trip",
    });
  });

  test("a repeat is the event's rule", () => {
    expect(reading("[T:Standup] [R:every weekday at 9:30]")).toMatchObject({
      repeat: ["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"],
      start: "2026-12-02 09:30",
      title: "Standup",
    });
  });

  test("a title with nothing to read leaves the slot as it was", () => {
    expect(reading("[T:Lunch]")).toEqual({
      ...shown(slot),
      moments: slot.startMoment,
      title: "Lunch",
    });
  });

  test("what the user set by hand wins, and an end it leaves before the start follows it", () => {
    expect(
      reading("[T:Lunch] [S:Friday 1pm]", { endTime: "12:00" })
    ).toMatchObject({ end: "2026-12-04 13:00", start: "2026-12-04 13:00" });
    expect(
      reading("[T:Lunch] [S:Friday 1pm]", { recurrence: ["RRULE:FREQ=DAILY"] })
    ).toMatchObject({ repeat: ["RRULE:FREQ=DAILY"], title: "Lunch" });
  });
});

describe("whenChanged", () => {
  test("keeps only the fields that differ, comparing days and rules by value", () => {
    expect(
      whenChanged(slot, {
        ...slot,
        endTime: "16:00",
        recurrence: [],
        startDate: day("2026-12-02"),
      })
    ).toEqual({ endTime: "16:00" });
  });
});
