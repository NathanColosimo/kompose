import { describe, expect, test } from "bun:test";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import type { TagSelect } from "../tag/contract";
import type { Task } from "../task/contract";
import type { SnapshotCalendar } from "./snapshot";
import { buildWidgetSnapshot } from "./snapshot";

// A Wednesday morning in Los Angeles (UTC-8).
const now = Temporal.ZonedDateTime.from(
  "2026-12-02T10:04:11.5-08:00[America/Los_Angeles]"
);
const today = now.toPlainDate();

function makeTag(overrides: Partial<TagSelect>): TagSelect {
  return {
    color: null,
    createdAt: Temporal.Instant.from("2026-11-01T00:00:00Z"),
    icon: "Tag",
    id: "tag",
    name: "Tag",
    updatedAt: Temporal.Instant.from("2026-11-01T00:00:00Z"),
    userId: "user",
    ...overrides,
  };
}

function makeTask(id: string, overrides: Partial<Task> = {}): Task {
  return {
    blocks: [],
    checklist: [],
    completedAt: overrides.status === "done" ? now.toInstant() : null,
    createdAt: now.toInstant(),
    description: null,
    dueDate: null,
    durationMinutes: 30,
    id,
    isException: false,
    links: [],
    parentTaskId: null,
    recurrence: null,
    seriesMasterId: null,
    startDate: null,
    startTime: null,
    status: "todo",
    subtaskPosition: 0,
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
  tasks?: Task[];
}) =>
  buildWidgetSnapshot({ calendars: [], now, tags: [], tasks: [], ...input });

describe("buildWidgetSnapshot", () => {
  test("lists today's tasks by section, Planned by time and the others as given", () => {
    const tasks = [
      makeTask("due-yesterday", { dueDate: today.subtract({ days: 1 }) }),
      makeTask("done-today", {
        startDate: today,
        startTime: at("09:00"),
        status: "done",
      }),
      makeTask("planned", { startDate: today, startTime: at("15:00") }),
      makeTask("planned-earlier", { startDate: today, startTime: at("14:30") }),
      makeTask("unplanned", { startDate: today }),
      makeTask("ended-this-morning", {
        startDate: today,
        startTime: at("08:00"),
      }),
      makeTask("carried-over", { startDate: today.subtract({ days: 2 }) }),
      makeTask("done-yesterday", {
        completedAt: now.subtract({ days: 1 }).toInstant(),
        status: "done",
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
      ["planned", "planned-earlier"],
      ["planned", "planned"],
      ["done", "done-today"],
    ]);
    // Unfinished tasks starting that day: the planned, unplanned and the one
    // that ended this morning; then tomorrow's.
    expect(snapshot.days.map((day) => day.openTaskCount)).toEqual([
      4, 1, 0, 0, 0, 0, 0,
    ]);
  });

  test("puts today's all-day items in the row and timed ones on the grid", () => {
    const snapshot = build({
      calendars: [
        makeCalendar("a1", [
          // The end date is exclusive: yesterday and today.
          {
            end: { date: "2026-12-03" },
            id: "offsite",
            start: { date: "2026-12-01" },
            summary: "Offsite",
          },
          {
            end: { date: "2026-12-04" },
            id: "tomorrow",
            start: { date: "2026-12-03" },
          },
          {
            end: { date: "2026-12-02" },
            id: "ended",
            start: { date: "2026-12-01" },
          },
        ]),
      ],
      tasks: [
        makeTask("untimed", {
          startDate: today,
          tags: [makeTag({ color: "rose" })],
        }),
        makeTask("untimed-done", { startDate: today, status: "done" }),
        makeTask("untimed-tomorrow", { startDate: today.add({ days: 1 }) }),
        makeTask("done", {
          startDate: today,
          startTime: at("09:00"),
          status: "done",
        }),
      ],
    });

    expect(snapshot.allDay).toEqual([
      { color: "#a8e6c6", kind: "event", title: "Offsite" },
      { color: "#eca9b2", kind: "task", title: "untimed" },
    ]);
    // A done task stays on the calendar, struck through.
    expect(snapshot.blocks).toEqual([
      {
        color: null,
        done: true,
        end: "2026-12-02T17:30:00Z",
        id: "done",
        kind: "task",
        start: "2026-12-02T17:00:00Z",
        title: "done",
      },
    ]);
  });

  test("keeps the blocks that touch the snapshot's seven days, by start", () => {
    const snapshot = build({
      calendars: [
        makeCalendar("a1", [
          timedEvent(
            "lunch",
            "2026-12-03T12:00:00-08:00",
            "2026-12-03T13:00:00-08:00"
          ),
        ]),
      ],
      tasks: [
        makeTask("last-night", {
          durationMinutes: 120,
          startDate: today.subtract({ days: 1 }),
          startTime: at("23:00"),
        }),
        makeTask("yesterday", {
          startDate: today.subtract({ days: 1 }),
          startTime: at("09:00"),
        }),
        makeTask("next-week", {
          startDate: today.add({ days: 7 }),
          startTime: at("09:00"),
        }),
      ],
    });

    expect(snapshot.blocks.map(({ id }) => id)).toEqual([
      "last-night",
      "a1:work:lunch",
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
    const { blocks } = build({
      calendars: [
        makeCalendar("account", [
          invited("declined", "declined"),
          invited("maybe", "tentative"),
          invited("unanswered", "needsAction"),
        ]),
      ],
    });
    expect(blocks.map((block) => block.title)).toEqual(["maybe", "unanswered"]);
  });
});
