import { describe, expect, test } from "bun:test";
import { eventChanges, savedSeriesRecurrence } from "./series-edit";

describe("eventChanges", () => {
  const shown = {
    colorId: "5",
    description: "Agenda",
    end: { dateTime: "2026-11-17T17:00:00Z" },
    location: "Room 1",
    start: { dateTime: "2026-11-17T16:00:00Z" },
    summary: "Standup",
  };
  const series = { recurringEventId: "standup", start: shown.start };
  const saves = (edits: Partial<Parameters<typeof eventChanges>[1]>) =>
    eventChanges(shown, { ...shown, ...edits }, series);

  test("is only what was edited", () => {
    expect(saves({})).toEqual({});
    expect(saves({ summary: "Planning" })).toEqual({ summary: "Planning" });
    const meeting = { conferenceId: "abc-defg-hij" };
    expect(saves({ conferenceData: meeting })).toEqual({
      conferenceData: meeting,
    });
  });

  test("stray spaces around a text aren't an edit", () => {
    expect(
      eventChanges(
        { ...shown, description: "Agenda\n" },
        { ...shown, summary: "Standup " },
        series
      )
    ).toEqual({});
  });

  test("a cleared field is null, as one left out stays", () => {
    expect(
      saves({ colorId: undefined, description: "", location: " " })
    ).toEqual({ colorId: null, description: null, location: null });
  });

  test("a repeat set to never is null", () => {
    expect(saves({ recurrence: [] })).toEqual({ recurrence: null });
  });

  test("a new end goes with its start", () => {
    const end = { dateTime: "2026-11-17T18:00:00Z" };
    expect(saves({ end })).toEqual({ end, start: shown.start });
  });

  test("a new repeat brings the time only for the zone it needs", () => {
    const { end } = shown;
    const start = { ...shown.start, timeZone: "America/New_York" };
    const recurrence = ["RRULE:FREQ=WEEKLY"];
    const repeatSaved = (saved: Parameters<typeof eventChanges>[2]) =>
      eventChanges({ ...shown, start }, { ...shown, recurrence, start }, saved);
    expect(repeatSaved(shown)).toEqual({ end, recurrence, start });
    // The event can have been moved elsewhere since.
    expect(repeatSaved({ start })).toEqual({ recurrence });
    // This meeting can have been moved, and the series would move there.
    expect(repeatSaved(series)).toEqual({ recurrence });
  });

  test("a repeat's end day takes the form the time has", () => {
    // Picked while the form was a timed event's, which is all day now.
    const start = { date: "2026-11-10", timeZone: "America/New_York" };
    const skipped = "EXDATE;VALUE=DATE:20261115";
    expect(
      saves({
        recurrence: ["RRULE:FREQ=DAILY;UNTIL=20261121T045959Z", skipped],
        start,
      }).recurrence
    ).toEqual(["RRULE:FREQ=DAILY;UNTIL=20261120", skipped]);
  });
});

describe("savedSeriesRecurrence", () => {
  const weekly = ["RRULE:FREQ=WEEKLY;BYDAY=MO"];

  test("is the series' own rules, from its master for an occurrence", () => {
    // An occurrence carries no rules of its own: its master has them.
    expect(savedSeriesRecurrence({ recurrence: undefined }, weekly)).toEqual(
      weekly
    );
    // The series itself has its own.
    const daily = ["RRULE:FREQ=DAILY"];
    expect(savedSeriesRecurrence({ recurrence: daily }, weekly)).toEqual(daily);
  });

  test("is none for a one-off event, whatever its draft adds", () => {
    // Not the draft's: a repeat added to a one-off event isn't a series yet.
    expect(savedSeriesRecurrence({ recurrence: [] }, undefined)).toEqual([]);
    expect(savedSeriesRecurrence({}, null)).toEqual([]);
  });
});
