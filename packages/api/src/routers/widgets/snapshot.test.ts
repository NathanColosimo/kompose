import { describe, expect, test } from "bun:test";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import type { TagSelect } from "../tag/contract";
import type { TaskSelectDecoded } from "../task/contract";
import type { SnapshotCalendar } from "./snapshot";
import { buildWidgetSnapshot, snapshotWindow } from "./snapshot";

// A Wednesday morning in Los Angeles (UTC-8).
const now = Temporal.ZonedDateTime.from(
  "2026-12-02T10:04:11.5-08:00[America/Los_Angeles]"
);
const today = now.toPlainDate();

function makeTag(overrides: Partial<TagSelect>): TagSelect {
  return {
    color: null,
    createdAt: "2026-11-01 00:00:00",
    icon: "Tag",
    id: "tag",
    name: "Tag",
    updatedAt: "2026-11-01 00:00:00",
    userId: "user",
    ...overrides,
  };
}

function makeTask(
  id: string,
  overrides: Partial<TaskSelectDecoded> = {}
): TaskSelectDecoded {
  return {
    createdAt: now.toInstant(),
    description: null,
    dueDate: null,
    durationMinutes: 30,
    id,
    isException: false,
    links: [],
    recurrence: null,
    seriesMasterId: null,
    startDate: null,
    startTime: null,
    status: "todo",
    tags: [],
    title: id,
    updatedAt: now.toInstant(),
    userId: "user",
    ...overrides,
  };
}

const at = (time: string) => Temporal.PlainTime.from(time);

function timedEvent(
  id: string,
  start: string,
  end: string,
  overrides: Partial<GoogleEvent> = {}
): GoogleEvent {
  return {
    end: { dateTime: end },
    id,
    start: { dateTime: start },
    summary: id,
    ...overrides,
  };
}

function makeCalendar(
  accountId: string,
  events: GoogleEvent[]
): SnapshotCalendar {
  return {
    accountId,
    calendar: { backgroundColor: "#0b8043", id: "work", summary: "Work" },
    colors: { event: { "11": { background: "#dc2127" } } },
    events,
  };
}

const build = (input: {
  calendars?: SnapshotCalendar[];
  tags?: TagSelect[];
  tasks?: TaskSelectDecoded[];
}) =>
  buildWidgetSnapshot({ calendars: [], now, tags: [], tasks: [], ...input });

describe("buildWidgetSnapshot", () => {
  test("covers seven days from today in the phone's zone", () => {
    const snapshot = build({});
    expect(snapshot.generatedAt).toBe("2026-12-02T18:04:11Z");
    expect(snapshot.timeZone).toBe("America/Los_Angeles");
    expect(snapshot.days.map((day) => day.date)).toEqual([
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
    ]);
    expect(snapshotWindow(now)).toEqual({
      timeMax: "2026-12-09T08:00:00Z",
      timeMin: "2026-12-02T08:00:00Z",
    });

    // 6 pm in Los Angeles is already tomorrow in Tokyo.
    expect(
      buildWidgetSnapshot({
        calendars: [],
        now: now.add({ hours: 8 }).withTimeZone("Asia/Tokyo"),
        tags: [],
        tasks: [],
      }).days[0]?.date
    ).toBe("2026-12-03");
  });

  test("lists today's tasks by section, keeping the given order inside each", () => {
    const sky = makeTag({ color: "sky", id: "sky" });
    const plain = makeTag({ id: "plain" });
    const tasks = [
      makeTask("due-yesterday", { dueDate: today.subtract({ days: 1 }) }),
      makeTask("done-today", {
        startDate: today,
        startTime: at("09:00"),
        status: "done",
      }),
      makeTask("planned", {
        durationMinutes: 60,
        startDate: today,
        startTime: at("15:00"),
        tags: [plain, sky],
      }),
      makeTask("unplanned", { startDate: today }),
      makeTask("ended-this-morning", {
        startDate: today,
        startTime: at("08:00"),
      }),
      makeTask("carried-over", { startDate: today.subtract({ days: 2 }) }),
      makeTask("done-yesterday", {
        status: "done",
        updatedAt: now.subtract({ days: 1 }).toInstant(),
      }),
      makeTask("tomorrow", { startDate: today.add({ days: 1 }) }),
      makeTask("inbox"),
    ];

    const snapshot = build({ tasks });

    expect(snapshot.tasks.map(({ id, section }) => [section, id])).toEqual([
      ["overdue", "due-yesterday"],
      ["overdue", "ended-this-morning"],
      ["unplanned", "unplanned"],
      ["unplanned", "carried-over"],
      ["planned", "planned"],
      ["done", "done-today"],
    ]);
    expect(snapshot.tasks.find(({ id }) => id === "planned")).toEqual({
      color: "#92cae6",
      durationMinutes: 60,
      id: "planned",
      section: "planned",
      start: "2026-12-02T23:00:00Z",
      title: "planned",
    });
    expect(snapshot.tasks.find(({ id }) => id === "unplanned")).toMatchObject({
      color: null,
      start: null,
    });
    // Unfinished tasks starting that day: planned, unplanned and the one
    // that ended this morning; then tomorrow's.
    expect(snapshot.days.map((day) => day.openTaskCount)).toEqual([
      3, 1, 0, 0, 0, 0, 0,
    ]);
  });

  test("puts scheduled tasks on the calendar, done ones included", () => {
    const snapshot = build({
      calendars: [
        makeCalendar("a1", [
          {
            end: { date: "2026-12-03" },
            id: "holiday",
            start: { date: "2026-12-02" },
            summary: "Holiday",
          },
        ]),
      ],
      tasks: [
        makeTask("todo", { startDate: today, startTime: at("15:00") }),
        makeTask("done", {
          startDate: today,
          startTime: at("09:00"),
          status: "done",
          tags: [makeTag({ color: "rose" })],
        }),
        makeTask("untimed-done", { startDate: today, status: "done" }),
        makeTask("untimed", {
          startDate: today,
          tags: [makeTag({ color: "rose" })],
        }),
        makeTask("untimed-tomorrow", { startDate: today.add({ days: 1 }) }),
        makeTask("undated"),
      ],
    });

    // A task with a date and no time is in the all-day row, after the all-day
    // events, the done ones last.
    expect(snapshot.days.slice(0, 3).map((day) => day.allDay)).toEqual([
      [
        {
          color: "#a8e6c6",
          id: "a1:work:holiday",
          kind: "event",
          title: "Holiday",
        },
        {
          color: "#eca9b2",
          done: false,
          id: "untimed",
          kind: "task",
          title: "untimed",
        },
        {
          color: null,
          done: true,
          id: "untimed-done",
          kind: "task",
          title: "untimed-done",
        },
      ],
      [
        {
          color: null,
          done: false,
          id: "untimed-tomorrow",
          kind: "task",
          title: "untimed-tomorrow",
        },
      ],
      [],
    ]);

    expect(snapshot.days[0]?.blocks).toEqual([
      {
        color: "#eca9b2",
        done: true,
        end: "2026-12-02T17:30:00Z",
        id: "done",
        kind: "task",
        start: "2026-12-02T17:00:00Z",
        title: "done",
      },
      {
        color: null,
        done: false,
        end: "2026-12-02T23:30:00Z",
        id: "todo",
        kind: "task",
        start: "2026-12-02T23:00:00Z",
        title: "todo",
      },
    ]);
  });

  test("shows a block that crosses midnight on both days with its real times", () => {
    const snapshot = build({
      calendars: [
        makeCalendar("a1", [
          timedEvent(
            "redeye",
            "2026-12-02T22:00:00-08:00",
            "2026-12-03T06:00:00-08:00"
          ),
        ]),
      ],
      tasks: [
        makeTask("late", {
          durationMinutes: 60,
          startDate: today,
          startTime: at("23:30"),
        }),
      ],
    });

    const [first, second, third] = snapshot.days;
    for (const day of [first, second]) {
      expect(
        day?.blocks.map(({ end, id, start }) => ({ end, id, start }))
      ).toEqual([
        {
          end: "2026-12-03T14:00:00Z",
          id: "a1:work:redeye",
          start: "2026-12-03T06:00:00Z",
        },
        {
          end: "2026-12-03T08:30:00Z",
          id: "late",
          start: "2026-12-03T07:30:00Z",
        },
      ]);
    }
    expect(third?.blocks).toEqual([]);
  });

  test("separates all-day events from timed ones and skips ones it can't place", () => {
    const snapshot = build({
      calendars: [
        makeCalendar("a1", [
          {
            end: { date: "2026-12-05" },
            id: "offsite",
            start: { date: "2026-12-03" },
          },
          timedEvent(
            "lunch",
            "2026-12-03T12:00:00-08:00",
            "2026-12-03T13:00:00-08:00"
          ),
          {
            end: { dateTime: "2026-12-03T13:00:00-08:00" },
            id: "half-dated",
            start: { date: "2026-12-03" },
          },
        ]),
      ],
    });

    // The end date is exclusive: the 3rd and 4th, not the 5th.
    expect(snapshot.days.map((day) => day.allDay.map(({ id }) => id))).toEqual([
      [],
      ["a1:work:offsite"],
      ["a1:work:offsite"],
      [],
      [],
      [],
      [],
    ]);
    expect(snapshot.days[1]?.allDay[0]).toEqual({
      color: "#a8e6c6",
      id: "a1:work:offsite",
      kind: "event",
      title: "(No title)",
    });
    expect(snapshot.days.map((day) => day.blocks.map(({ id }) => id))).toEqual([
      [],
      ["a1:work:lunch"],
      [],
      [],
      [],
      [],
      [],
    ]);
  });

  test("gives an event its own color, its meeting link and its place", () => {
    const shared = timedEvent(
      "standup",
      "2026-12-02T09:30:00-08:00",
      "2026-12-02T10:00:00-08:00",
      {
        conferenceData: {
          entryPoints: [{ uri: "https://meet.google.com/abc-defg-hij" }],
        },
        location: " Room 4 ",
      }
    );
    const snapshot = build({
      calendars: [
        makeCalendar("a1", [
          shared,
          timedEvent(
            "review",
            "2026-12-02T11:00:00-08:00",
            "2026-12-02T12:00:00-08:00",
            { colorId: "11" }
          ),
        ]),
        // The same event on a second account stays a separate block.
        makeCalendar("a2", [shared]),
      ],
    });

    expect(snapshot.days[0]?.blocks).toEqual([
      {
        color: "#a8e6c6",
        end: "2026-12-02T18:00:00Z",
        id: "a1:work:standup",
        kind: "event",
        location: "Room 4",
        meeting: {
          label: "Google Meet",
          url: "https://meet.google.com/abc-defg-hij",
        },
        start: "2026-12-02T17:30:00Z",
        title: "standup",
      },
      expect.objectContaining({ id: "a2:work:standup" }),
      {
        color: "#e6a8aa",
        end: "2026-12-02T20:00:00Z",
        id: "a1:work:review",
        kind: "event",
        location: null,
        meeting: null,
        start: "2026-12-02T19:00:00Z",
        title: "review",
      },
    ]);
  });

  test("gives tags their swatch", () => {
    const snapshot = build({
      tags: [
        makeTag({ color: "sage", id: "t1", name: "Errands" }),
        makeTag({ id: "t2", name: "Work" }),
      ],
    });
    expect(snapshot.tags).toEqual([
      { color: "#abd1a3", id: "t1", name: "Errands" },
      { color: null, id: "t2", name: "Work" },
    ]);
  });

  test("keeps local days through a clock change", () => {
    // New York falls back on Sunday 1 November 2026, a 25-hour day.
    const friday = Temporal.ZonedDateTime.from(
      "2026-10-30T10:00:00-04:00[America/New_York]"
    );
    const snapshot = buildWidgetSnapshot({
      calendars: [],
      now: friday,
      tags: [],
      tasks: [
        makeTask("before", {
          startDate: Temporal.PlainDate.from("2026-10-31"),
          startTime: at("23:30"),
        }),
        makeTask("after", {
          startDate: Temporal.PlainDate.from("2026-11-02"),
          startTime: at("09:00"),
        }),
      ],
    });

    expect(snapshotWindow(friday)).toEqual({
      timeMax: "2026-11-06T05:00:00Z",
      timeMin: "2026-10-30T04:00:00Z",
    });
    expect(
      snapshot.days.map(({ blocks, date }) => [date, blocks.length])
    ).toEqual([
      ["2026-10-30", 0],
      ["2026-10-31", 1],
      ["2026-11-01", 0],
      ["2026-11-02", 1],
      ["2026-11-03", 0],
      ["2026-11-04", 0],
      ["2026-11-05", 0],
    ]);
    expect(snapshot.days[1]?.blocks[0]?.start).toBe("2026-11-01T03:30:00Z");
    expect(snapshot.days[3]?.blocks[0]?.start).toBe("2026-11-02T14:00:00Z");
  });

  test("ends a day at the next day's start where the clocks skip midnight", () => {
    // Cairo went from 00:00 to 01:00 on Friday 24 April 2026.
    const friday = Temporal.ZonedDateTime.from(
      "2026-04-24T10:00:00+03:00[Africa/Cairo]"
    );
    const snapshot = buildWidgetSnapshot({
      calendars: [],
      now: friday,
      tags: [],
      tasks: [
        makeTask("just-after-midnight", {
          startDate: Temporal.PlainDate.from("2026-04-25"),
          startTime: at("00:15"),
        }),
      ],
    });

    expect(snapshotWindow(friday)).toEqual({
      timeMax: "2026-04-30T21:00:00Z",
      timeMin: "2026-04-23T22:00:00Z",
    });
    expect(snapshot.days.map(({ blocks }) => blocks.length)).toEqual([
      0, 1, 0, 0, 0, 0, 0,
    ]);
  });

  test("leaves out an invitation the user declined", () => {
    const invited = (id: string, responseStatus: string) =>
      timedEvent(id, "2026-12-02T20:00:00Z", "2026-12-02T21:00:00Z", {
        attendees: [
          { email: "host@example.com", responseStatus: "accepted" },
          { email: "me@example.com", responseStatus, self: true },
        ],
      });
    const [day] = build({
      calendars: [
        makeCalendar("account", [
          invited("declined", "declined"),
          invited("maybe", "tentative"),
          invited("unanswered", "needsAction"),
        ]),
      ],
    }).days;
    expect(day?.blocks.map((block) => block.title)).toEqual([
      "maybe",
      "unanswered",
    ]);
  });
});
