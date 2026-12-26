import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { Effect } from "effect";
import { ConflictError } from "./src/api-client";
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

test("a create whose answer was lost changes the event Google made then, and brings it back if it was deleted", async () => {
  const made = {
    end: { dateTime: "2026-12-14T10:00:00-05:00" },
    id: "019c",
    start: { dateTime: "2026-12-14T09:00:00-05:00" },
    summary: "Dentist",
  };
  const newest = { ...made, summary: "Dentist, with Ana" };
  // Invited on Google's own page since.
  const attendees = [{ email: "ana@example.com" }];
  spyOn(Events.prototype, "create").mockRejectedValueOnce(
    new ConflictError(409, {}, "Already exists", new Headers())
  );
  spyOn(Events.prototype, "retrieve").mockResolvedValueOnce({
    ...made,
    attendees,
    guestsCanModify: true,
    status: "cancelled",
  });
  const update = spyOn(Events.prototype, "update").mockResolvedValueOnce(
    newest
  );
  const google = makeGoogleCalendarService("test-token");

  expect(
    await Effect.runPromise(google.createEvent("primary", newest, [made]))
  ).toMatchObject(newest);
  const { id, ...written } = newest;
  expect(update).toHaveBeenLastCalledWith(id, {
    ...written,
    attendees,
    calendarId: "primary",
    guestsCanModify: true,
    status: "confirmed",
  });
});

test("an add whose ID Google has already is asked for once, and writes nothing", async () => {
  const made = {
    end: { dateTime: "2026-12-14T10:00:00-05:00" },
    id: "019c",
    start: { dateTime: "2026-12-14T09:00:00-05:00" },
    summary: "Dentist",
  };
  const sent: string[] = [];
  spyOn(globalThis, "fetch").mockImplementation(((_url, init) => {
    const method = init?.method?.toUpperCase() ?? "GET";
    sent.push(method);
    return Promise.resolve(
      method === "POST"
        ? Response.json({ error: { code: 409 } }, { status: 409 })
        : Response.json(made)
    );
  }) as typeof fetch);
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(google.createEvent("primary", made));
  expect(sent).toEqual(["POST", "GET"]);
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
