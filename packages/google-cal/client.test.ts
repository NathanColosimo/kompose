import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { Effect } from "effect";
import { Events } from "./src/api-client/resources/calendars/events";
import { CalendarList } from "./src/api-client/resources/users/me/calendar-list";
import { makeGoogleCalendarService } from "./src/client";
import { EventSchema } from "./src/schema";

// The SDK's type for a list of events is its class of requests.
const eventList = (items: object[]) =>
  Object.assign(Object.create(Events.prototype), { items });

// A split asks for the days that were deleted.
beforeEach(() => {
  spyOn(Events.prototype, "instances").mockResolvedValue(eventList([]));
});

afterEach(() => {
  mock.restore();
});

test("listCalendarIds follows page tokens even when a page has no items", async () => {
  spyOn(CalendarList.prototype, "list")
    .mockResolvedValueOnce({ nextPageToken: "second-page" })
    .mockResolvedValueOnce({
      items: [{ id: "work", summary: "Work" }],
    });
  const google = makeGoogleCalendarService("test-token");

  expect(await Effect.runPromise(google.listCalendarIds())).toEqual(["work"]);
});

test("listCalendars fails instead of returning a partial list when a later page fails", async () => {
  const cause = new Error("Google request failed");
  spyOn(CalendarList.prototype, "list")
    .mockResolvedValueOnce({
      items: [{ id: "primary", summary: "Personal" }],
      nextPageToken: "second-page",
    })
    .mockRejectedValueOnce(cause);
  const google = makeGoogleCalendarService("test-token");

  const result = await Effect.runPromise(
    google
      .listCalendars()
      .pipe(Effect.catchTag("GoogleApiError", (error) => Effect.succeed(error)))
  );

  expect(result).toMatchObject({ _tag: "GoogleApiError", cause });
});

test("listCalendars validates calendars on later pages", async () => {
  spyOn(CalendarList.prototype, "list")
    .mockResolvedValueOnce({
      items: [{ id: "primary", summary: "Personal" }],
      nextPageToken: "second-page",
    })
    .mockResolvedValueOnce({ items: [{ id: "work" }] });
  const google = makeGoogleCalendarService("test-token");

  const result = await Effect.runPromise(
    google
      .listCalendars()
      .pipe(
        Effect.catchTag("GoogleCalendarZodError", (error) =>
          Effect.succeed(error)
        )
      )
  );

  expect(result).toMatchObject({ _tag: "GoogleCalendarZodError" });
});

test("listCalendars returns calendars from every page", async () => {
  const list = spyOn(CalendarList.prototype, "list")
    .mockResolvedValueOnce({
      items: [{ id: "primary", summary: "Personal" }],
      nextPageToken: "second-page",
    })
    .mockResolvedValueOnce({
      items: [{ id: "work", summary: "Work" }],
    });
  const google = makeGoogleCalendarService("test-token");

  const calendars = await Effect.runPromise(google.listCalendars());

  expect(calendars).toEqual([
    { id: "primary", summary: "Personal" },
    { id: "work", summary: "Work" },
  ]);
  expect(list).toHaveBeenCalledTimes(2);
  expect(list).toHaveBeenNthCalledWith(1, {
    maxResults: 250,
    pageToken: undefined,
  });
  expect(list).toHaveBeenNthCalledWith(2, {
    maxResults: 250,
    pageToken: "second-page",
  });
});

test("saving an event sends Google's own copy of the settings Kompose doesn't show", async () => {
  const settings = {
    guestsCanInviteOthers: false,
    guestsCanModify: true,
    guestsCanSeeOtherGuests: false,
    reminders: {
      overrides: [{ method: "popup", minutes: 30 }],
      useDefault: false,
    },
    transparency: "transparent",
    visibility: "private",
  };
  const inGoogle = EventSchema.parse({
    ...settings,
    end: { dateTime: "2026-12-14T10:00:00-05:00" },
    id: "dentist",
    start: { dateTime: "2026-12-14T09:00:00-05:00" },
    summary: "Dentist",
  });
  const update = spyOn(Events.prototype, "update").mockResolvedValueOnce(
    inGoogle
  );
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(
    google.updateEvent(
      "primary",
      inGoogle.id,
      {
        end: inGoogle.end,
        // An older copy than Google's, and none of the other settings.
        reminders: { useDefault: true },
        start: inGoogle.start,
        summary: "Dentist, moved",
      },
      "this",
      inGoogle
    )
  );

  expect(update).toHaveBeenCalledWith(
    "dentist",
    expect.objectContaining({ ...settings, summary: "Dentist, moved" })
  );
});

test("editing from the first occurrence reads and updates the series once", async () => {
  const dates = { start: { date: "2026-12-14" }, end: { date: "2026-12-15" } };
  const master = { ...dates, id: "series", recurrence: ["RRULE:FREQ=WEEKLY"] };
  const retrieve = spyOn(Events.prototype, "retrieve").mockResolvedValue(
    master
  );
  const update = spyOn(Events.prototype, "update").mockResolvedValue(master);
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(
    google.updateEvent(
      "primary",
      "first",
      { ...dates, summary: "Edited" },
      "following",
      { ...dates, id: "first", recurringEventId: master.id }
    )
  );

  expect(retrieve).toHaveBeenCalledTimes(1);
  expect(retrieve).toHaveBeenCalledWith("series", { calendarId: "primary" });
  expect(update).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith("series", {
    ...dates,
    calendarId: "primary",
    recurrence: master.recurrence,
    summary: "Edited",
  });
});

test.each([
  ["no repeat sent", undefined, "RRULE:FREQ=DAILY;COUNT=4"],
  ["the same", "RRULE:FREQ=DAILY;COUNT=6", "RRULE:FREQ=DAILY;COUNT=4"],
  ["a new one", "RRULE:FREQ=DAILY;COUNT=10", "RRULE:FREQ=DAILY;COUNT=10"],
])("splitting six days on the third, repeat: %s", async (_, sent, made) => {
  const day = (start: number) => ({
    start: { date: `2026-12-${start}` },
    end: { date: `2026-12-${start + 1}` },
  });
  const recurrence = ["RRULE:FREQ=DAILY;COUNT=6"];
  const master = { ...day(14), id: "series", recurrence };
  spyOn(Events.prototype, "retrieve").mockResolvedValue(master);
  spyOn(Events.prototype, "update").mockResolvedValue(master);
  const create = spyOn(Events.prototype, "create").mockResolvedValue(master);
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(
    google.updateEvent(
      "primary",
      "third",
      { ...day(16), summary: "Edited", recurrence: sent ? [sent] : undefined },
      "following",
      { ...day(16), id: "third", recurringEventId: master.id }
    )
  );

  expect(create.mock.calls[0]).toMatchObject([
    "primary",
    { ...day(16), recurrence: [made], summary: "Edited" },
  ]);
});

test.each([
  ["refused, takes the new series back", "RRULE:FREQ=WEEKLY", ["new"]],
  ["done without an answer, stays", "RRULE:FREQ=WEEKLY;UNTIL=20261227", []],
])(
  "a split whose end of the old series is %s",
  async (_, inGoogle, removed) => {
    const day = (start: number) => ({
      start: { date: `2026-12-${start}` },
      end: { date: `2026-12-${start + 1}` },
    });
    const old = { ...day(14), id: "series", recurrence: ["RRULE:FREQ=WEEKLY"] };
    spyOn(Events.prototype, "retrieve")
      .mockResolvedValueOnce(old)
      .mockResolvedValueOnce({ ...old, recurrence: [inGoogle] });
    spyOn(Events.prototype, "update").mockRejectedValue(new Error("No answer"));
    spyOn(Events.prototype, "create").mockResolvedValue({ ...old, id: "new" });
    const remove = spyOn(Events.prototype, "delete").mockResolvedValue(
      undefined
    );
    const google = makeGoogleCalendarService("test-token");

    const result = await Effect.runPromise(
      google
        .updateEvent("primary", "third", day(28), "following", {
          ...day(28),
          id: "third",
          recurringEventId: old.id,
        })
        .pipe(Effect.catch(() => Effect.succeed(null)))
    );

    expect(remove.mock.calls.map(([id]) => id)).toEqual(removed);
    expect(result?.id).toBe(removed.length > 0 ? undefined : "new");
  }
);

test("a split leaves out the days that were deleted, at the new time", async () => {
  const at = (day: string, start: string, end: string) => ({
    end: { dateTime: `${day}T${end}`, timeZone: "America/New_York" },
    start: { dateTime: `${day}T${start}`, timeZone: "America/New_York" },
  });
  const exdate = "EXDATE;TZID=America/New_York:";
  const master = {
    ...at("2027-03-01", "10:00:00-05:00", "11:00:00-05:00"),
    id: "series",
    recurrence: ["RRULE:FREQ=WEEKLY", `${exdate}20270322T100000`],
  };
  const second = {
    ...at("2027-03-08", "10:00:00-05:00", "11:00:00-05:00"),
    id: "second",
    recurringEventId: "series",
  };
  spyOn(Events.prototype, "retrieve").mockResolvedValue(master);
  spyOn(Events.prototype, "update").mockResolvedValue(master);
  // The clocks change on March 14.
  spyOn(Events.prototype, "instances").mockResolvedValue(
    eventList([
      { originalStartTime: second.start, status: "confirmed" },
      {
        originalStartTime: { dateTime: "2027-03-15T14:00:00Z" },
        status: "cancelled",
      },
    ])
  );
  const create = spyOn(Events.prototype, "create").mockResolvedValue(master);
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(
    google.updateEvent(
      "primary",
      "second",
      at("2027-03-08", "11:00:00-05:00", "12:00:00-05:00"),
      "following",
      second
    )
  );

  expect(create.mock.calls[0]?.[1]?.recurrence).toEqual([
    "RRULE:FREQ=WEEKLY",
    `${exdate}20270322T110000`,
    `${exdate}20270315T110000`,
  ]);
});

test("a deleted event keeps what it says in Google", async () => {
  const event = {
    description: "Bring the plan",
    end: { date: "2026-12-15" },
    location: "Room 2A",
    start: { date: "2026-12-14" },
    summary: "Interview",
  };
  const update = spyOn(Events.prototype, "update").mockResolvedValue({});
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(
    google.deleteEvent("primary", "interview", "this", {
      ...event,
      id: "interview",
    })
  );

  expect(update.mock.calls[0]).toMatchObject([
    "interview",
    { ...event, status: "cancelled" },
  ]);
});

test("deleting a series uses the checked occurrence's series ID without another read", async () => {
  const retrieve = spyOn(Events.prototype, "retrieve").mockRejectedValue(
    new Error("unexpected read")
  );
  const remove = spyOn(Events.prototype, "delete").mockResolvedValue(undefined);
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(
    google.deleteEvent("primary", "first", "all", {
      start: { date: "2026-12-14" },
      end: { date: "2026-12-15" },
      id: "first",
      recurringEventId: "series",
    })
  );

  expect(retrieve).not.toHaveBeenCalled();
  expect(remove).toHaveBeenCalledWith("series", { calendarId: "primary" });
});
