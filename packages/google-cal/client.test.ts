import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { Effect } from "effect";
import { Events } from "./src/api-client/resources/calendars/events";
import { CalendarList } from "./src/api-client/resources/users/me/calendar-list";
import { makeGoogleCalendarService } from "./src/client";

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

const guests = [
  { email: "organizer@example.com", organizer: true },
  { email: "me@example.com", responseStatus: "needsAction", self: true },
  { email: "guest@example.com", responseStatus: "accepted" },
];
const invitation = {
  attendees: guests,
  end: { dateTime: "2026-12-08T15:30:00Z" },
  id: "invite",
  organizer: { email: "organizer@example.com" },
  start: { dateTime: "2026-12-08T15:00:00Z" },
  summary: "Roadmap review",
};

test("updateEvent sends the event's guests and who Google should email", async () => {
  const update = spyOn(Events.prototype, "update").mockResolvedValue(
    invitation
  );
  const google = makeGoogleCalendarService("test-token");
  const { id: _id, organizer: _organizer, ...edited } = invitation;

  await Effect.runPromise(
    google.updateEvent("work", "invite", edited, "this", invitation, "all")
  );

  expect(update).toHaveBeenCalledWith("invite", {
    ...edited,
    calendarId: "work",
    sendUpdates: "all",
  });
});

test("a save of a whole series that names no guests keeps the series' guests", async () => {
  // The web app's series saves send only the fields the user changed.
  const series = {
    ...invitation,
    id: "series",
    recurrence: ["RRULE:FREQ=WEEKLY"],
  };
  const update = spyOn(Events.prototype, "update").mockResolvedValue(series);
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(
    google.updateEvent(
      "work",
      "series",
      { end: series.end, start: series.start, summary: "Renamed" },
      "all",
      series
    )
  );

  expect(update).toHaveBeenCalledTimes(1);
  expect(update.mock.calls[0]?.[1]).toMatchObject({
    attendees: guests,
    summary: "Renamed",
  });
});

test("createEvent passes who Google should email, and no one when it isn't said", async () => {
  const create = spyOn(Events.prototype, "create").mockResolvedValue(
    invitation
  );
  const google = makeGoogleCalendarService("test-token");
  const { id: _id, organizer: _organizer, ...event } = invitation;

  await Effect.runPromise(google.createEvent("work", event, "none"));
  await Effect.runPromise(google.createEvent("work", event));

  expect(create).toHaveBeenNthCalledWith(1, "work", {
    ...event,
    sendUpdates: "none",
  });
  expect(create).toHaveBeenNthCalledWith(2, "work", {
    ...event,
    sendUpdates: undefined,
  });
});

test("respondToEvent changes only the account's own answer and emails the organizer", async () => {
  const update = spyOn(Events.prototype, "update").mockResolvedValue(
    invitation
  );
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(
    google.respondToEvent("work", invitation, "declined")
  );

  expect(update).toHaveBeenCalledTimes(1);
  expect(update.mock.calls[0]?.[1]).toMatchObject({
    attendees: [
      guests[0],
      { email: "me@example.com", responseStatus: "declined", self: true },
      guests[2],
    ],
    calendarId: "work",
    sendUpdates: "all",
    summary: "Roadmap review",
  });
});

test("respondToEvent keeps an occurrence an occurrence of its series", async () => {
  const update = spyOn(Events.prototype, "update").mockResolvedValue(
    invitation
  );
  const google = makeGoogleCalendarService("test-token");
  const originalStartTime = { dateTime: "2026-12-08T15:00:00Z" };

  await Effect.runPromise(
    google.respondToEvent(
      "work",
      { ...invitation, originalStartTime, recurringEventId: "series" },
      "accepted"
    )
  );

  expect(update.mock.calls[0]?.[1]).toMatchObject({
    originalStartTime,
    recurringEventId: "series",
  });
});

test("respondToEvent fails for an event the account isn't a guest of", async () => {
  const update = spyOn(Events.prototype, "update");
  const google = makeGoogleCalendarService("test-token");

  const result = await Effect.runPromise(
    google
      .respondToEvent(
        "work",
        { ...invitation, attendees: guests.slice(2) },
        "accepted"
      )
      .pipe(Effect.catchTag("GoogleApiError", (error) => Effect.succeed(error)))
  );

  expect(result).toMatchObject({ _tag: "GoogleApiError" });
  expect(update).not.toHaveBeenCalled();
});
