import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { Effect } from "effect";
import { Events } from "./src/api-client/resources/calendars/events";
import { CalendarList } from "./src/api-client/resources/users/me/calendar-list";
import { makeGoogleCalendarService } from "./src/client";
import { withEventReply } from "./src/event-guests";
import type { RecurrenceScope } from "./src/schema";
import { EventSchema } from "./src/schema";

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

test("saving an event sends Google's own copy of its guests and of settings Kompose doesn't show", async () => {
  const settings = {
    attendees: [{ email: "leo@example.com" }, { email: "ana@example.com" }],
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
        // Older copies than Google's, and none of the other settings.
        attendees: [{ email: "leo@example.com" }],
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

test("a change of the guests is made to Google's own list, in each scope", async () => {
  const leo = { email: "leo@example.com", responseStatus: "accepted" };
  const ana = { additionalGuests: 1, email: "ana@example.com" };
  const dates = {
    end: { dateTime: "2026-12-14T15:00:00Z" },
    start: { dateTime: "2026-12-14T14:00:00Z" },
  };
  const series = {
    ...dates,
    attendees: [leo, ana],
    id: "series",
    recurrence: ["RRULE:FREQ=WEEKLY"],
  };
  const second = {
    attendees: [leo, ana],
    end: { dateTime: "2026-12-21T15:00:00Z" },
    id: "second",
    recurringEventId: series.id,
    start: { dateTime: "2026-12-21T14:00:00Z" },
  };
  spyOn(Events.prototype, "retrieve").mockResolvedValue(series);
  const google = makeGoogleCalendarService("test-token");

  const writes = async (scope: RecurrenceScope) => {
    const update = spyOn(Events.prototype, "update").mockResolvedValue(second);
    const create = spyOn(Events.prototype, "create").mockResolvedValue(second);
    update.mockClear();
    create.mockClear();
    await Effect.runPromise(
      google.updateEvent(
        "primary",
        second.id,
        // An old list, from before Ana was invited.
        { ...dates, attendees: [leo] },
        scope,
        second,
        { add: ["sam@example.com"], remove: [leo.email], sendUpdates: "none" }
      )
    );
    return [...update.mock.calls, ...create.mock.calls].map(([id, sent]) => ({
      emails: sent?.sendUpdates,
      guests: sent?.attendees,
      id,
    }));
  };

  const guests = [ana, { email: "sam@example.com" }];
  expect(await writes("this")).toEqual([
    { emails: "none", guests, id: "second" },
  ]);
  expect(await writes("all")).toEqual([
    { emails: "none", guests, id: "series" },
  ]);
  // The old series ends with its own guests, and the new one has the change.
  expect(await writes("following")).toEqual([
    { emails: "none", guests: [leo, ana], id: "series" },
    { emails: "none", guests, id: "primary" },
  ]);
});

test("each write of a move to another calendar says whether to email the guests", async () => {
  const series = {
    end: { dateTime: "2026-12-14T15:00:00Z" },
    id: "series",
    recurrence: ["RRULE:FREQ=WEEKLY"],
    start: { dateTime: "2026-12-14T14:00:00Z" },
  };
  const second = {
    end: { dateTime: "2026-12-21T15:00:00Z" },
    id: "second",
    recurringEventId: series.id,
    start: { dateTime: "2026-12-21T14:00:00Z" },
  };
  spyOn(Events.prototype, "retrieve").mockResolvedValue(series);
  const writes = (["move", "update", "create"] as const).map((method) =>
    spyOn(Events.prototype, method).mockResolvedValue(second).mockClear()
  );
  const google = makeGoogleCalendarService("test-token");

  await Promise.all(
    (["this", "all", "following"] as const).map((scope) =>
      Effect.runPromise(
        google.moveEvent("primary", second.id, "work", scope, second, "none")
      )
    )
  );

  const sent = writes.flatMap(({ mock: { calls } }) =>
    calls.map(([id, params]) => [id, params?.sendUpdates])
  );
  expect(sent).toEqual([
    ["second", "none"],
    ["series", "none"],
    ["series", "none"],
    ["work", "none"],
  ]);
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

test("deleting one event sends only that it's cancelled, so the rest of it stays", async () => {
  const review = {
    end: { dateTime: "2026-12-21T15:00:00Z" },
    id: "review_20261221T140000Z",
    recurringEventId: "review",
    start: { dateTime: "2026-12-21T14:00:00Z" },
    summary: "Design review",
  };
  const patch = spyOn(Events.prototype, "patch").mockResolvedValue(review);
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(
    google.deleteEvent("primary", review.id, "this", review)
  );

  expect(patch.mock.calls).toEqual([
    [review.id, { calendarId: "primary", status: "cancelled" }],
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

test("each kind of delete says which guests to email", async () => {
  const series = {
    end: { dateTime: "2026-12-14T15:00:00Z" },
    id: "series",
    recurrence: ["RRULE:FREQ=WEEKLY"],
    start: { dateTime: "2026-12-14T14:00:00Z" },
  };
  const second = {
    end: { dateTime: "2026-12-21T15:00:00Z" },
    id: "second",
    recurringEventId: series.id,
    start: { dateTime: "2026-12-21T14:00:00Z" },
  };
  spyOn(Events.prototype, "retrieve").mockResolvedValue(series);
  const writes = (["patch", "update"] as const).map((method) =>
    spyOn(Events.prototype, method).mockResolvedValue(second).mockClear()
  );
  const remove = spyOn(Events.prototype, "delete")
    .mockResolvedValue(undefined)
    .mockClear();
  const google = makeGoogleCalendarService("test-token");

  await Promise.all(
    (["this", "following", "all"] as const).map((scope) =>
      Effect.runPromise(
        google.deleteEvent("primary", second.id, scope, second, "all")
      )
    )
  );

  const sent = [...writes, remove].flatMap(({ mock: { calls } }) =>
    calls.map(([id, params]) => [id, params?.sendUpdates])
  );
  expect(sent).toEqual([
    ["second", "all"],
    ["series", "all"],
    ["series", "all"],
  ]);
});

const invitation = EventSchema.parse({
  attendees: [
    { email: "maya@example.com", organizer: true, responseStatus: "accepted" },
    { email: "me@example.com", responseStatus: "needsAction", self: true },
  ],
  end: { dateTime: "2026-12-14T10:00:00-05:00" },
  id: "review-0114",
  organizer: { email: "maya@example.com" },
  recurringEventId: "review",
  start: { dateTime: "2026-12-14T09:00:00-05:00" },
  summary: "Design review",
});

const declined = withEventReply(invitation, "declined");

test("an answer sends Google only the account's own entry, and emails the organizer", async () => {
  const patch = spyOn(Events.prototype, "patch").mockResolvedValue(declined);
  spyOn(Events.prototype, "retrieve").mockResolvedValue(declined);
  const google = makeGoogleCalendarService("test-token");
  const answer = {
    attendees: [{ email: "me@example.com", responseStatus: "declined" }],
    attendeesOmitted: true,
    calendarId: "primary",
    sendUpdates: "all" as const,
  };

  await Effect.runPromise(
    google.respondToEvent("primary", invitation, "declined", "this")
  );
  await Effect.runPromise(
    google.respondToEvent("primary", invitation, "declined", "all")
  );

  expect(patch.mock.calls).toEqual([
    ["review-0114", answer],
    ["review", answer],
  ]);
});

test("an answer for the whole series also reaches the meeting it's given from", async () => {
  // Answered on its own before, it keeps that answer when its series changes.
  const accepted = withEventReply(invitation, "accepted");
  const patch = spyOn(Events.prototype, "patch").mockResolvedValue(declined);
  spyOn(Events.prototype, "retrieve").mockResolvedValue(accepted);
  const google = makeGoogleCalendarService("test-token");

  const saved = await Effect.runPromise(
    google.respondToEvent("primary", accepted, "declined", "all")
  );

  expect(patch.mock.calls.map(([eventId]) => eventId)).toEqual([
    "review",
    "review-0114",
  ]);
  expect(saved).toEqual(declined);
});

test("an event the account isn't a guest of can't be answered", async () => {
  const patch = spyOn(Events.prototype, "patch");
  const google = makeGoogleCalendarService("test-token");

  const result = await Effect.runPromise(
    google
      .respondToEvent(
        "primary",
        { ...invitation, attendees: invitation.attendees?.slice(0, 1) },
        "accepted",
        "this"
      )
      .pipe(Effect.catchTag("GoogleApiError", (error) => Effect.succeed(error)))
  );

  expect(result).toMatchObject({ _tag: "GoogleApiError" });
  expect(patch).not.toHaveBeenCalled();
});

test("the answer it already has isn't sent again", async () => {
  const patch = spyOn(Events.prototype, "patch");
  const google = makeGoogleCalendarService("test-token");

  const kept = await Effect.runPromise(
    google.respondToEvent("primary", declined, "declined", "this")
  );

  expect(kept).toEqual(declined);
  expect(patch).not.toHaveBeenCalled();
});
