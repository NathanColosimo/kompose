import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { Effect } from "effect";
import { APIError, ConflictError } from "./src/api-client";
import { Events } from "./src/api-client/resources/calendars/events";
import { CalendarList } from "./src/api-client/resources/users/me/calendar-list";
import { makeGoogleCalendarService } from "./src/client";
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

test("a create whose answer was lost returns the event Google made then", async () => {
  const made = {
    end: { dateTime: "2026-12-14T10:00:00-05:00" },
    id: "019c",
    start: { dateTime: "2026-12-14T09:00:00-05:00" },
  };
  spyOn(Events.prototype, "create").mockRejectedValueOnce(
    new ConflictError(409, {}, "Already exists", new Headers())
  );
  spyOn(Events.prototype, "retrieve").mockResolvedValueOnce(made);
  const google = makeGoogleCalendarService("test-token");

  expect(
    await Effect.runPromise(google.createEvent("primary", made))
  ).toMatchObject(made);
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
  const remove = spyOn(Events.prototype, "delete")
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(
      APIError.generate(410, undefined, undefined, new Headers())
    );
  const google = makeGoogleCalendarService("test-token");
  const deleteSeries = google.deleteEvent("primary", "first", "all", {
    start: { date: "2026-12-14" },
    end: { date: "2026-12-15" },
    id: "first",
    recurringEventId: "series",
  });

  await Effect.runPromise(deleteSeries);
  expect(retrieve).not.toHaveBeenCalled();
  expect(remove).toHaveBeenCalledWith("series", { calendarId: "primary" });
  // Already deleted, on a try whose answer was lost.
  await Effect.runPromise(deleteSeries);
});

test("a deleted event comes back by its status alone, unless Google no longer has it", async () => {
  const failure = (status: number) =>
    APIError.generate(status, undefined, undefined, new Headers());
  const patch = spyOn(Events.prototype, "patch")
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce(failure(404))
    .mockRejectedValueOnce(failure(410))
    .mockRejectedValueOnce(failure(403));
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(google.restoreEvent("primary", "dentist"));
  expect(patch).toHaveBeenCalledWith("dentist", {
    calendarId: "primary",
    status: "confirmed",
  });

  const restore = Effect.flip(google.restoreEvent("primary", "dentist"));
  const [notFound, gone, forbidden] = await Effect.runPromise(
    Effect.all([restore, restore, restore])
  );
  expect(notFound._tag).toBe("GoogleEventGoneError");
  expect(gone._tag).toBe("GoogleEventGoneError");
  expect(forbidden._tag).toBe("GoogleApiError");
});
