import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { Effect, Exit } from "effect";
import { ConflictError } from "./src/api-client";
import { Events } from "./src/api-client/resources/calendars/events";
import { CalendarList } from "./src/api-client/resources/users/me/calendar-list";
import { makeGoogleCalendarService } from "./src/client";
import { movedSeries } from "./src/event-changes";
import type { Event, EventChanges, NewEvent } from "./src/schema";

beforeEach(() => {
  // No day of a series was deleted alone. The API client's type of a list is
  // merged with this class, so an answer doesn't fit it.
  spyOn(Events.prototype, "list").mockResolvedValue({ items: [] } as never);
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

test.each([{ colorId: null }, { recurrence: null }])(
  "a save fails when Google keeps what it cleared: %j",
  async (changes) => {
    const event = {
      colorId: "5",
      end: { date: "2026-12-15" },
      id: "dentist",
      recurrence: ["RRULE:FREQ=WEEKLY"],
      start: { date: "2026-12-14" },
    };
    spyOn(Events.prototype, "patch").mockResolvedValueOnce(event);
    const google = makeGoogleCalendarService("test-token");

    const result = await Effect.runPromise(
      google
        .updateEvent("primary", "dentist", changes, "this", event)
        .pipe(
          Effect.catchTag("GoogleApiError", (error) => Effect.succeed(error))
        )
    );

    expect(result).toMatchObject({ _tag: "GoogleApiError" });
  }
);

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
    changes: EventChanges,
    meeting: Event = moved,
    recurrence = series.recurrence
  ): Promise<{ created: unknown[]; patched: unknown[] }> => {
    spyOn(Events.prototype, "retrieve").mockResolvedValue({
      ...series,
      recurrence,
    });
    const patch = spyOn(Events.prototype, "patch").mockResolvedValue({
      ...series,
      recurrence: changes.recurrence === null ? undefined : series.recurrence,
    });
    const create = spyOn(Events.prototype, "create").mockResolvedValue(series);
    const google = makeGoogleCalendarService("test-token");
    await Effect.runPromise(
      google.updateEvent("primary", meeting.id, changes, scope, meeting)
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
          id: expect.any(String),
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

  // Only a rule that names Monday can't go on from the moved meeting's Tuesday.
  test.each([
    { day: "21", rule: "RRULE:FREQ=WEEKLY;BYDAY=MO" },
    { day: "22", rule: "RRULE:FREQ=WEEKLY" },
    { day: "22", rule: "RRULE:FREQ=WEEKLY;BYDAY=MO", to: "BYDAY=TU" },
  ])(
    "with a new time from a moved meeting on, goes on from the $day: $rule $to",
    async ({ day, rule, to }) => {
      const { created } = await save(
        "following",
        {
          end: at("2026-12-22T18:00:00-05:00"),
          recurrence: to && [`RRULE:FREQ=WEEKLY;${to}`],
          start: at("2026-12-22T17:00:00-05:00"),
        },
        moved,
        [rule]
      );
      expect(created).toMatchObject([
        {
          end: at(`2026-12-${day}T18:00:00-05:00`),
          start: at(`2026-12-${day}T17:00:00-05:00`),
        },
      ]);
    }
  );

  test("set to never repeat, is its first meeting alone", async () => {
    expect(await save("all", { recurrence: null })).toEqual({
      created: [],
      patched: [["series", { calendarId: "primary", recurrence: null }]],
    });
  });

  test("set to never repeat from a moved meeting on, ends with that one", async () => {
    const { created, patched } = await save("following", { recurrence: null });
    expect(created).toEqual([
      {
        end: moved.end,
        id: expect.any(String),
        start: moved.start,
        summary: "Choir",
      },
    ]);
    expect(patched).toMatchObject([
      ["series", { recurrence: ["RRULE:FREQ=WEEKLY;UNTIL=20261222T005959Z"] }],
    ]);
  });

  test("set to never repeat from its moved first meeting on, is that one", async () => {
    const first = { ...moved, originalStartTime: series.start };
    const { created, patched } = await save(
      "following",
      { recurrence: null },
      { ...first, location: "Church" }
    );
    expect(created).toEqual([]);
    expect(patched).toMatchObject([
      [
        "series",
        {
          end: moved.end,
          location: "Church",
          recurrence: null,
          start: moved.start,
        },
      ],
    ]);
  });

  test.each([
    { ended: false, title: "refuses to end it goes back to one series" },
    { ended: true, title: "ends without an answer stays split" },
  ])("that Google $title", async ({ ended }) => {
    const create = spyOn(Events.prototype, "create").mockResolvedValue(series);
    const remove = spyOn(Events.prototype, "delete").mockResolvedValue();
    spyOn(Events.prototype, "patch").mockRejectedValue(new Error("No answer"));
    spyOn(Events.prototype, "retrieve")
      .mockResolvedValueOnce(series)
      .mockResolvedValueOnce({
        ...series,
        recurrence: ended
          ? ["RRULE:FREQ=WEEKLY;UNTIL=20261222T005959Z"]
          : series.recurrence,
      });
    const google = makeGoogleCalendarService("test-token");

    const saved = await Effect.runPromiseExit(
      google.updateEvent(
        "primary",
        moved.id,
        { summary: "Singing" },
        "following",
        moved
      )
    );

    expect(Exit.isSuccess(saved)).toBe(ended);
    const made = create.mock.calls.map(([, event]) => event as NewEvent);
    expect<unknown>(remove.mock.calls).toEqual(
      ended ? [] : [[made[0]?.id, { calendarId: "primary" }]]
    );
  });

  test("split with a room asks for it once the old one has ended", async () => {
    const guest = { email: "nia@example.com" };
    const attendees = [guest, { email: "hall@example.com", resource: true }];
    const booked = { ...series, attendees };
    spyOn(Events.prototype, "retrieve").mockResolvedValue(booked);
    const create = spyOn(Events.prototype, "create").mockResolvedValue(series);
    const patch = spyOn(Events.prototype, "patch").mockResolvedValue(booked);
    const google = makeGoogleCalendarService("test-token");

    const saved = await Effect.runPromise(
      google.updateEvent("primary", moved.id, {}, "following", moved)
    );

    expect(create.mock.calls[0]?.[1]).toMatchObject({ attendees: [guest] });
    expect(patch.mock.calls.map(([, changes]) => changes)).toMatchObject([
      { recurrence: ["RRULE:FREQ=WEEKLY;UNTIL=20261222T005959Z"] },
      { attendees },
    ]);
    expect(saved.attendees).toEqual(attendees);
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

  describe("on a Monday in its rule, one meeting moved to Wednesday", () => {
    const monday = {
      ...moved,
      end: at("2026-12-21T21:00:00-05:00"),
      start: at("2026-12-21T20:00:00-05:00"),
    };
    const wednesday = {
      end: at("2026-12-23T21:00:00-05:00"),
      start: at("2026-12-23T20:00:00-05:00"),
    };

    test("takes the whole series along", async () => {
      const rule = ["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO"];
      const { patched } = await save("all", wednesday, monday, rule);
      expect(patched).toMatchObject([
        [
          "series",
          {
            end: at("2026-10-07T21:00:00-04:00"),
            recurrence: ["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=WE"],
            start: at("2026-10-07T20:00:00-04:00"),
          },
        ],
      ]);
    });

    test("takes the later ones along, and the earlier ones stay", async () => {
      const rule = ["RRULE:FREQ=WEEKLY;BYDAY=MO"];
      const { created, patched } = await save(
        "following",
        wednesday,
        monday,
        rule
      );
      expect(created).toMatchObject([
        { ...wednesday, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=WE"] },
      ]);
      expect(patched).toMatchObject([
        [
          "series",
          { recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261222T005959Z"] },
        ],
      ]);
    });

    test("back on its own day, one moved by hand leaves the series", () => {
      const own = { end: monday.end, start: monday.start };
      expect(
        movedSeries(series, { ...monday, ...wednesday }, own)
      ).toBeUndefined();
    });

    test("one that started on another day stays in its own weeks", async () => {
      // It started on a Monday, and every second week it's on Tuesday.
      const rule = ["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU"];
      const tuesday = {
        end: at("2026-12-29T21:00:00-05:00"),
        id: "series_20261230T010000Z",
        originalStartTime: at("2026-12-29T20:00:00-05:00"),
        recurringEventId: "series",
        start: at("2026-12-29T20:00:00-05:00"),
      };
      const back = {
        end: at("2026-12-28T21:00:00-05:00"),
        start: at("2026-12-28T20:00:00-05:00"),
      };
      const { patched } = await save("all", back, tuesday, rule);
      expect(patched[0]).not.toHaveProperty("1.recurrence");
    });

    test("from the first meeting on, a daily series starts on the new day", async () => {
      const first = { ...monday, ...series, originalStartTime: series.start };
      const tuesday = {
        end: at("2026-10-06T21:00:00-04:00"),
        start: at("2026-10-06T20:00:00-04:00"),
      };
      const daily = ["RRULE:FREQ=DAILY"];
      const { created, patched } = await save(
        "following",
        tuesday,
        first,
        daily
      );
      expect(created).toEqual([]);
      expect(patched).toMatchObject([["series", tuesday]]);
    });

    test("a day the rule doesn't have, from an older app, isn't its start", async () => {
      const rule = ["RRULE:FREQ=WEEKLY;BYDAY=MO,TH"];
      const { created } = await save("following", wednesday, monday, rule);
      expect(created).toMatchObject([{ start: monday.start }]);
      const first = { ...monday, originalStartTime: series.start };
      const { patched } = await save("following", wednesday, first, rule);
      expect(patched.at(-1)).toMatchObject(["series", { start: series.start }]);
    });

    test.each([
      "RRULE:FREQ=WEEKLY;BYDAY=MO,TH",
      "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261229T010000Z",
      "RRULE:FREQ=MONTHLY;BYDAY=1MO",
    ])("leaves the days of %s alone", async (rule) => {
      const { patched } = await save("all", wednesday, monday, [rule]);
      expect(patched).toMatchObject([
        ["series", { start: at("2026-10-05T20:00:00-04:00") }],
      ]);
      expect(patched[0]).not.toHaveProperty("1.recurrence");
    });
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
