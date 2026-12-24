import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { Effect } from "effect";
import { APIError, ConflictError } from "./src/api-client";
import { Events } from "./src/api-client/resources/calendars/events";
import { CalendarList } from "./src/api-client/resources/users/me/calendar-list";
import { makeGoogleCalendarService } from "./src/client";
import type { EventChanges } from "./src/schema";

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

const zone = "America/New_York";
const at = (dateTime: string) => ({ dateTime, timeZone: zone });

test("saving one event sends only what changed, and null for what was cleared", async () => {
  const dentist = {
    colorId: "5",
    end: { date: "2026-12-15" },
    id: "dentist",
    start: { date: "2026-12-14" },
    summary: "Dentist",
  };
  const start = at("2026-12-14T09:00:00-05:00");
  const end = at("2026-12-14T10:00:00-05:00");
  const patch = spyOn(Events.prototype, "patch").mockResolvedValueOnce({
    end,
    id: "dentist",
    start,
    summary: "Dentist",
  });
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(
    google.updateEvent(
      "primary",
      "dentist",
      { colorId: null, end, start },
      "this",
      dentist
    )
  );

  expect<unknown>(patch.mock.calls).toEqual([
    [
      "dentist",
      {
        calendarId: "primary",
        colorId: null,
        // Patched into the old time, which was all day.
        end: { ...end, date: null },
        start: { ...start, date: null },
      },
    ],
  ]);
});

test("one meeting that cleared a field can show its series' own", async () => {
  const meeting = {
    colorId: "5",
    end: { date: "2026-12-15" },
    id: "series_20261214",
    recurringEventId: "series",
    start: { date: "2026-12-14" },
  };
  spyOn(Events.prototype, "patch").mockResolvedValueOnce(meeting);
  const google = makeGoogleCalendarService("test-token");

  expect(
    await Effect.runPromise(
      google.updateEvent(
        "primary",
        meeting.id,
        { colorId: null },
        "this",
        meeting
      )
    )
  ).toEqual(meeting);
});

test("a save fails when Google keeps what it cleared", async () => {
  const event = {
    colorId: "5",
    end: { date: "2026-12-15" },
    id: "dentist",
    start: { date: "2026-12-14" },
  };
  spyOn(Events.prototype, "patch").mockResolvedValueOnce(event);
  const google = makeGoogleCalendarService("test-token");

  const result = await Effect.runPromise(
    google
      .updateEvent("primary", "dentist", { colorId: null }, "this", event)
      .pipe(Effect.catchTag("GoogleApiError", (error) => Effect.succeed(error)))
  );

  expect(result).toMatchObject({ _tag: "GoogleApiError" });
});

describe("a weekly series from October, at eight in the evening", () => {
  const series = {
    end: at("2026-10-05T21:00:00-04:00"),
    id: "series",
    recurrence: ["RRULE:FREQ=WEEKLY"],
    start: at("2026-10-05T20:00:00-04:00"),
    summary: "Choir",
  };
  // December's third, moved to the next afternoon.
  const moved = {
    end: at("2026-12-22T15:00:00-05:00"),
    id: "series_20261222T010000Z",
    originalStartTime: at("2026-12-21T20:00:00-05:00"),
    recurringEventId: "series",
    start: at("2026-12-22T14:00:00-05:00"),
    summary: "Choir",
  };
  const save = async (
    scope: "all" | "following",
    changes: EventChanges
  ): Promise<{ created: unknown[]; patched: unknown[] }> => {
    spyOn(Events.prototype, "retrieve").mockResolvedValue(series);
    const patch = spyOn(Events.prototype, "patch").mockResolvedValue(series);
    const create = spyOn(Events.prototype, "create").mockResolvedValue(series);
    const google = makeGoogleCalendarService("test-token");
    await Effect.runPromise(
      google.updateEvent("primary", moved.id, changes, scope, moved)
    );
    return {
      created: create.mock.calls.map(([, event]) => event),
      patched: patch.mock.calls,
    };
  };

  test("renamed from a moved meeting, keeps its time", async () => {
    expect(await save("all", { summary: "Singing" })).toEqual({
      created: [],
      patched: [["series", { calendarId: "primary", summary: "Singing" }]],
    });
  });

  test("renamed from a moved meeting on, goes on at its own time", async () => {
    expect(await save("following", { summary: "Singing" })).toEqual({
      created: [
        {
          end: at("2026-12-21T21:00:00-05:00"),
          recurrence: series.recurrence,
          start: at("2026-12-21T20:00:00-05:00"),
          summary: "Singing",
        },
      ],
      patched: [
        [
          "series",
          {
            calendarId: "primary",
            recurrence: ["RRULE:FREQ=WEEKLY;UNTIL=20261222T005959Z"],
          },
        ],
      ],
    });
  });

  test("takes a new time on its own first day", async () => {
    // In UTC, as the apps send it: another date, and an hour off October's.
    const { patched } = await save("all", {
      end: at("2026-12-22T02:30:00Z"),
      start: at("2026-12-22T01:30:00Z"),
    });
    expect(patched).toMatchObject([
      [
        "series",
        {
          end: at("2026-10-05T21:30:00-04:00"),
          start: at("2026-10-05T20:30:00-04:00"),
        },
      ],
    ]);
  });
});

test("editing from the first occurrence reads and changes the series once", async () => {
  const dates = { start: { date: "2026-12-14" }, end: { date: "2026-12-15" } };
  const master = { ...dates, id: "series", recurrence: ["RRULE:FREQ=WEEKLY"] };
  const retrieve = spyOn(Events.prototype, "retrieve").mockResolvedValue(
    master
  );
  const patch = spyOn(Events.prototype, "patch").mockResolvedValue(master);
  const google = makeGoogleCalendarService("test-token");

  await Effect.runPromise(
    google.updateEvent("primary", "first", { summary: "Edited" }, "following", {
      ...dates,
      id: "first",
      recurringEventId: master.id,
    })
  );

  expect(retrieve.mock.calls).toEqual([["series", { calendarId: "primary" }]]);
  expect<unknown>(patch.mock.calls).toEqual([
    ["series", { calendarId: "primary", summary: "Edited" }],
  ]);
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
