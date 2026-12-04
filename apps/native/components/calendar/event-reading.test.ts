import { describe, expect, test } from "bun:test";
import { resolveFields } from "@kompose/task-parser/fields";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { parseMarkup } from "@kompose/task-parser/spans";
import { Temporal } from "temporal-polyfill";
import type { CreateEventDraft } from "@/components/calendar/calendar-editor-types";
import { readEventTitle } from "@/components/calendar/event-reading";

// A Wednesday.
const now = Temporal.ZonedDateTime.from(
  "2026-12-02T09:00:00-05:00[America/New_York]"
);

/** A 30-minute event at 3:00 PM that day, as an empty slot opens one. */
const initial: CreateEventDraft = {
  allDay: false,
  calendar: { accountId: "account", calendarId: "calendar" },
  description: "",
  endDate: Temporal.PlainDate.from("2026-12-02"),
  endTime: Temporal.PlainTime.from("15:30"),
  location: "",
  mode: "create",
  recurrence: [],
  startDate: Temporal.PlainDate.from("2026-12-02"),
  startTime: Temporal.PlainTime.from("15:00"),
  summary: "",
};

/** The title a typed text saves as, and when the event is. */
function reading(marked: string) {
  const { spans, text } = parseMarkup(marked);
  const read: ParsedTask = {
    ...resolveFields({ now, spans, text }),
    spans,
    tags: [],
  };
  const { draft, title } = readEventTitle(initial, read, text);
  return {
    end: `${draft.endDate} ${draft.endTime}`,
    start: `${draft.startDate} ${draft.startTime}`,
    title,
  };
}

describe("readEventTitle", () => {
  test("sets the day, the start and the length, and keeps the rest as the title", () => {
    expect(reading("[T:Lunch with Ana] [S:Friday 1pm] [M:45m]")).toEqual({
      end: "2026-12-04 13:45:00",
      start: "2026-12-04 13:00:00",
      title: "Lunch with Ana",
    });
  });

  test("keeps the slot's time for a day alone, and its length for a time alone", () => {
    expect(reading("[T:Team offsite] [S:next tuesday]")).toEqual({
      end: "2026-12-08 15:30:00",
      start: "2026-12-08 15:00:00",
      title: "Team offsite",
    });
    expect(reading("[T:Dentist] at [S:10am]")).toEqual({
      end: "2026-12-02 10:30:00",
      start: "2026-12-02 10:00:00",
      title: "Dentist",
    });
  });

  test("ends the next day when the length runs past midnight", () => {
    expect(reading("[T:Flight home] [S:11pm] [M:2h]")).toEqual({
      end: "2026-12-03 01:00:00",
      start: "2026-12-02 23:00:00",
      title: "Flight home",
    });
  });

  test("leaves tags and other words an event has no field for in the title", () => {
    expect(
      reading("[T:Review] [S:thursday 2pm] [D:high priority] [G:#work]").title
    ).toBe("Review high priority #work");
  });

  test("reads nothing from a title that would be empty", () => {
    expect(reading("[S:Lunch]")).toEqual({
      end: "2026-12-02 15:30:00",
      start: "2026-12-02 15:00:00",
      title: null,
    });
  });
});
