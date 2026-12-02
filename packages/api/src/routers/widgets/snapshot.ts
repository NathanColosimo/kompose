import {
  normalizeGoogleColors,
  resolveGoogleEventColors,
} from "@kompose/google-cal/colors";
import { extractMeetingLink } from "@kompose/google-cal/meeting";
import type {
  Calendar,
  Colors,
  Event as GoogleEvent,
} from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import { daySegment, googleEventSpan } from "../../lib/calendar-days";
import { tagSwatch, taskTagSwatch } from "../tag/colors";
import type { TagSelect } from "../tag/contract";
import type { TaskSelectDecoded } from "../task/contract";
import {
  deriveTaskPresentation,
  TODAY_SECTION_ORDER,
} from "../task/presentation";
import type { WidgetSnapshot } from "./contract";
import { SNAPSHOT_DAYS } from "./contract";

/** A calendar the snapshot shows, with its events in the snapshot's window. */
export interface SnapshotCalendar {
  accountId: string;
  calendar: Calendar;
  /** The account's palette, as Google sends it. */
  colors: Colors;
  events: GoogleEvent[];
}

type Day = WidgetSnapshot["days"][number];

/** Swift's default ISO 8601 parser rejects fractional seconds. */
const instantString = (time: Temporal.ZonedDateTime) =>
  time.toInstant().toString({ smallestUnit: "second" });

/** The events to read for a snapshot: from the start of today, for its days. */
export function snapshotWindow(now: Temporal.ZonedDateTime): {
  timeMax: string;
  timeMin: string;
} {
  const today = now.toPlainDate();
  const startOf = (day: Temporal.PlainDate) =>
    day.toZonedDateTime(now.timeZoneId).toInstant().toString();
  return {
    timeMax: startOf(today.add({ days: SNAPSHOT_DAYS })),
    timeMin: startOf(today),
  };
}

/**
 * The snapshot for `now`, whose zone is the phone's. Events and tasks are
 * placed, sectioned and colored by the rules the apps use.
 */
export function buildWidgetSnapshot({
  calendars,
  now,
  tags,
  tasks,
}: {
  calendars: SnapshotCalendar[];
  now: Temporal.ZonedDateTime;
  tags: TagSelect[];
  tasks: TaskSelectDecoded[];
}): WidgetSnapshot {
  const timeZone = now.timeZoneId;
  const today = now.toPlainDate();
  const taskStart = (task: TaskSelectDecoded) =>
    task.startDate && task.startTime
      ? task.startDate.toZonedDateTime({ plainTime: task.startTime, timeZone })
      : null;

  const allDay: {
    chip: Day["allDay"][number];
    end: Temporal.PlainDate;
    start: Temporal.PlainDate;
  }[] = [];
  const timed: {
    block: Day["blocks"][number];
    end: Temporal.ZonedDateTime;
    start: Temporal.ZonedDateTime;
  }[] = [];

  for (const { accountId, calendar, colors, events } of calendars) {
    const palette = normalizeGoogleColors(colors);
    for (const event of events) {
      const span = googleEventSpan(event, timeZone);
      if (!span) {
        continue;
      }
      const shared = {
        color:
          resolveGoogleEventColors({
            calendarBackgroundColor: calendar.backgroundColor,
            calendarColorId: calendar.colorId,
            calendarPalette: palette.calendar,
            colorId: event.colorId,
            palette: palette.event,
          }).background ?? null,
        id: `${accountId}:${calendar.id}:${event.id}`,
        title: event.summary || "(No title)",
      };
      if (span.allDay) {
        allDay.push({ chip: shared, end: span.end, start: span.start });
        continue;
      }
      timed.push({
        block: {
          ...shared,
          end: instantString(span.end),
          kind: "event",
          location: event.location?.trim() || null,
          meeting: extractMeetingLink(event),
          start: instantString(span.start),
        },
        end: span.end,
        start: span.start,
      });
    }
  }

  for (const task of tasks) {
    const start = taskStart(task);
    if (!start) {
      continue;
    }
    const end = start.add({ minutes: task.durationMinutes });
    timed.push({
      block: {
        color: taskTagSwatch(task.tags) ?? null,
        done: task.status === "done",
        end: instantString(end),
        id: task.id,
        kind: "task",
        start: instantString(start),
        title: task.title,
      },
      end,
      start,
    });
  }

  const { compare } = Temporal.ZonedDateTime;
  timed.sort((a, b) => compare(a.start, b.start) || compare(a.end, b.end));

  const context = { now, timeZone, today };
  const sections = tasks.map(
    (task) => deriveTaskPresentation(task, context).section
  );

  return {
    days: Array.from({ length: SNAPSHOT_DAYS }, (_, index) => {
      const day = today.add({ days: index });
      return {
        allDay: allDay
          .filter(
            ({ end, start }) =>
              Temporal.PlainDate.compare(day, start) >= 0 &&
              Temporal.PlainDate.compare(day, end) < 0
          )
          .map(({ chip }) => chip),
        blocks: timed
          .filter(({ end, start }) => daySegment(start, end, day, timeZone))
          .map(({ block }) => block),
        date: day.toString(),
        openTaskCount: tasks.filter(
          (task) => task.status !== "done" && task.startDate?.equals(day)
        ).length,
      };
    }),
    generatedAt: instantString(now),
    tags: tags.map(({ color, id, name }) => ({
      color: tagSwatch(color) ?? null,
      id,
      name,
    })),
    tasks: TODAY_SECTION_ORDER.flatMap((section) =>
      tasks
        .filter((_, index) => sections[index] === section)
        .map((task) => {
          const start = taskStart(task);
          return {
            color: taskTagSwatch(task.tags) ?? null,
            durationMinutes: task.durationMinutes,
            id: task.id,
            section,
            start: start ? instantString(start) : null,
            title: task.title,
          };
        })
    ),
    timeZone,
  };
}
