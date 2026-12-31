/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { mergeEventEdits } from "@kompose/state/event-reading";
import { parsedTask } from "@kompose/task-parser/parser";
import { parseMarkup } from "@kompose/task-parser/spans";
import { Temporal } from "temporal-polyfill";
import {
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { endDateFor, moveEventFormStart } from "./event-edit-utils";
import type { WhenValues } from "./event-title-reading";
import {
  changedFields,
  editsAfterTaskTab,
  readEventForm,
} from "./event-title-reading";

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
  return {
    allDay: values.allDay,
    end: `${pickerDateToTemporal(values.endDate)} ${values.endTime}`,
    repeat: values.recurrence,
    start: `${pickerDateToTemporal(values.startDate)} ${values.startTime}`,
  };
}

function reading(marked: string, edits: Partial<WhenValues> = {}) {
  const { spans, text } = parseMarkup(marked);
  const { title, values } = readEventForm({
    base: slot,
    edits,
    read: parsedTask(text, now, spans, [], []),
    now,
  });
  return { ...shown(values), moments: values.startMoment, title };
}

describe("readEventForm", () => {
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

  test("a picked start day keeps the number of days typed", () => {
    expect(
      reading("[T:Ski trip] [S:dec 19-21]", { startDate: day("2026-12-23") })
    ).toMatchObject({
      allDay: true,
      start: "2026-12-23 15:00",
      end: "2026-12-25 15:30",
    });
  });

  test("changing the title to an overnight range replaces the picker's end clock", () => {
    const initial = { ...slot, startTime: "22:00", endTime: "23:00" };
    const picked = moveEventFormStart(
      initial,
      {
        date: Temporal.PlainDate.from("2026-12-23"),
        time: Temporal.PlainTime.from("22:30"),
      },
      now.timeZoneId
    );
    const edits = mergeEventEdits(
      {},
      changedFields(initial, { ...initial, ...picked })
    );
    expect(reading("[T:Maintenance] [S:10pm-1am]", edits)).toMatchObject({
      start: "2026-12-23 22:30",
      end: "2026-12-24 01:30",
    });
  });

  test("a picked end date keeps the clock from the moved range", () => {
    expect(
      reading("[T:Maintenance] [S:10am-11am]", {
        startTime: "13:00",
        endDate: day("2026-12-03"),
      })
    ).toMatchObject({ start: "2026-12-02 13:00", end: "2026-12-03 14:00" });
  });

  test("a repeat is the event's rule", () => {
    expect(reading("[T:Standup] [R:every weekday at 9:30]")).toMatchObject({
      repeat: ["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"],
      start: "2026-12-02 09:30",
      title: "Standup",
    });
  });

  test("a weekday and a day it starts on repeat from then on", () => {
    expect(
      reading("[T:Choir] [S:tuesday 4pm] starting [S:jan 4]")
    ).toMatchObject({
      repeat: ["RRULE:FREQ=WEEKLY"],
      start: "2027-01-05 16:00",
      title: "Choir",
    });
  });

  test("a title with nothing to read leaves the slot as it was", () => {
    expect(reading("[T:Lunch]")).toEqual({
      ...shown(slot),
      moments: slot.startMoment,
      title: "Lunch",
    });
  });

  test("what the user set by hand wins, and an end's day follows the start", () => {
    expect(
      reading("[T:Lunch] [S:Friday 1pm]", { endTime: "17:00" })
    ).toMatchObject({ end: "2026-12-04 17:00", start: "2026-12-04 13:00" });
    expect(
      reading("[T:Lunch] [S:Friday 1pm]", { endTime: "12:00" })
    ).toMatchObject({ end: "2026-12-04 12:00", start: "2026-12-04 13:00" });
    expect(
      reading("[T:Lunch] [S:Friday 1pm]", { recurrence: ["RRULE:FREQ=DAILY"] })
    ).toMatchObject({ repeat: ["RRULE:FREQ=DAILY"], title: "Lunch" });
  });

  test("an end set before the start by hand stays, for the form to flag", () => {
    expect(reading("[T:Lunch]", { endTime: "14:00" })).toMatchObject({
      end: "2026-12-02 14:00",
      start: "2026-12-02 15:00",
    });
  });
});

describe("an end picked by hand", () => {
  // Friday 7 to 9 PM, and each pick over what the form shows by then.
  const dinner: WhenValues = {
    ...slot,
    endDate: day("2026-12-04"),
    endMoment: undefined,
    endTime: "21:00",
    startDate: day("2026-12-04"),
    startMoment: undefined,
    startTime: "19:00",
  };
  const afterPicks = (
    ...picks: ((form: WhenValues) => Partial<WhenValues>)[]
  ) => {
    let edits: Partial<WhenValues> = {};
    const values = () =>
      readEventForm({ base: dinner, edits, now, read: null }).values;
    for (const pick of picks) {
      const form = values();
      edits = mergeEventEdits(
        edits,
        changedFields(form, { ...form, ...pick(form) })
      );
    }
    return shown(values());
  };
  const endAt = (endTime: string) => (form: WhenValues) => ({
    endDate: endDateFor(form, endTime),
    endTime,
  });

  test("keeps its day when the start moved in between", () => {
    expect(
      afterPicks(
        endAt("23:00"),
        (form) =>
          moveEventFormStart(
            form,
            { time: Temporal.PlainTime.from("21:00") },
            now.timeZoneId
          ),
        endAt("23:30")
      )
    ).toMatchObject({ end: "2026-12-04 23:30", start: "2026-12-04 21:00" });
  });

  test("goes to the day picked for it after its time", () => {
    expect(
      afterPicks(endAt("23:00"), () => ({ endDate: day("2026-12-06") }))
    ).toMatchObject({ end: "2026-12-06 23:00", start: "2026-12-04 19:00" });
  });
});

describe("editsAfterTaskTab", () => {
  const shownHere: WhenValues = {
    ...slot,
    recurrence: ["RRULE:FREQ=WEEKLY"],
    startTime: "14:00",
  };
  const handedBack: WhenValues = {
    ...shownHere,
    endMoment: undefined,
    recurrence: [],
    startMoment: undefined,
  };

  test("keeps a time set by hand that came back as it was", () => {
    expect(
      editsAfterTaskTab({ startTime: "14:00" }, shownHere, handedBack)
    ).toEqual({ startTime: "14:00" });
  });

  test("takes a time changed on the task tab as set by hand", () => {
    expect(
      editsAfterTaskTab({}, shownHere, { ...handedBack, startTime: "16:00" })
    ).toEqual({ startTime: "16:00" });
  });

  test("leaves the repeat the task tab dropped to the title", () => {
    expect(
      editsAfterTaskTab(
        { recurrence: ["RRULE:FREQ=WEEKLY"] },
        shownHere,
        handedBack
      )
    ).toEqual({});
  });
});

describe("changedFields", () => {
  test("keeps only the fields that differ, comparing days and rules by value", () => {
    expect(
      changedFields(slot, {
        ...slot,
        endTime: "16:00",
        recurrence: [],
        startDate: day("2026-12-02"),
      })
    ).toEqual({ endTime: "16:00" });
  });

  test("leaves out the times of a day that's all day before and after", () => {
    const allDay = { ...slot, allDay: true };
    expect(changedFields(allDay, { ...allDay, startTime: "16:00" })).toEqual(
      {}
    );
    expect(changedFields(slot, { ...allDay, startTime: "16:00" })).toEqual({
      allDay: true,
      startTime: "16:00",
    });
  });

  test("compares days by the day, as a slot's date holds its time", () => {
    const later = new Date(slot.startDate);
    later.setHours(1, 45);
    expect(changedFields(slot, { ...slot, startDate: later })).toEqual({});
  });
});
