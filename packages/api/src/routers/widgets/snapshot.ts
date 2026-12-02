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

/**
 * Whether [start, end) touches `day`, so an overnight item shows on both
 * days. A zero-length item (Google allows one) is on its start's day,
 * midnight included.
 */
function touchesDay(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  day: Temporal.PlainDate,
  timeZone: string
): boolean {
  const { compare } = Temporal.ZonedDateTime;
  const dayStart = day.toZonedDateTime({ timeZone });
  // The next day's own start: where a zone skips midnight, a day added to
  // this one's 01:00 start would end an hour late.
  const dayEnd = day.add({ days: 1 }).toZonedDateTime({ timeZone });
  const endsBefore =
    compare(start, end) === 0
      ? compare(start, dayStart) < 0
      : compare(end, dayStart) <= 0;
  return !endsBefore && compare(start, dayEnd) < 0;
}

/**
 * Where the calendar puts a Google event: in the all-day row when it has
 * dates and no times (the end date is exclusive), on the grid when both ends
 * are times. Null for an event it can't place (one end a date and the other
 * a time, or unparseable).
 */
function googleEventSpan(
  { end, start }: Pick<GoogleEvent, "end" | "start">,
  timeZone: string
) {
  try {
    if (start.date && !start.dateTime && !end.dateTime) {
      const startDate = Temporal.PlainDate.from(start.date);
      return {
        allDay: true as const,
        end: end.date
          ? Temporal.PlainDate.from(end.date)
          : startDate.add({ days: 1 }),
        start: startDate,
      };
    }
    if (!(start.dateTime && end.dateTime)) {
      return null;
    }
    return {
      allDay: false as const,
      end: Temporal.Instant.from(end.dateTime).toZonedDateTimeISO(timeZone),
      start: Temporal.Instant.from(start.dateTime).toZonedDateTimeISO(timeZone),
    };
  } catch {
    return null;
  }
}

/**
 * The apps strike a declined invitation through. A widget has no room for
 * what isn't happening, so it leaves it out.
 */
const isDeclined = (event: GoogleEvent) =>
  event.attendees?.some(
    (guest) => guest.self && guest.responseStatus === "declined"
  );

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

const taskStart = (task: TaskSelectDecoded, timeZone: string) =>
  task.startDate && task.startTime
    ? task.startDate.toZonedDateTime({ plainTime: task.startTime, timeZone })
    : null;

interface CalendarItems {
  allDay: {
    chip: Day["allDay"][number];
    end: Temporal.PlainDate;
    start: Temporal.PlainDate;
  }[];
  timed: {
    block: Day["blocks"][number];
    end: Temporal.ZonedDateTime;
    start: Temporal.ZonedDateTime;
  }[];
}

/** The events the calendar shows, before they are split into days. */
function eventItems(
  calendars: SnapshotCalendar[],
  timeZone: string
): CalendarItems {
  const { allDay, timed }: CalendarItems = { allDay: [], timed: [] };
  for (const { accountId, calendar, colors, events } of calendars) {
    const palette = normalizeGoogleColors(colors);
    for (const event of events) {
      const span = isDeclined(event) ? null : googleEventSpan(event, timeZone);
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
        kind: "event" as const,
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
          location: event.location?.trim() || null,
          meeting: extractMeetingLink(event),
          start: instantString(span.start),
        },
        end: span.end,
        start: span.start,
      });
    }
  }

  return { allDay, timed };
}

/** The tasks with a date, the same way. */
function taskItems(
  tasks: TaskSelectDecoded[],
  timeZone: string
): CalendarItems {
  const { allDay, timed }: CalendarItems = { allDay: [], timed: [] };
  // Open before done, so the done ones end the all-day row.
  const doneLast = [...tasks].sort(
    (a, b) => Number(a.status === "done") - Number(b.status === "done")
  );
  for (const task of doneLast) {
    if (!task.startDate) {
      continue;
    }
    const shared = {
      color: taskTagSwatch(task.tags) ?? null,
      done: task.status === "done",
      id: task.id,
      kind: "task" as const,
      title: task.title,
    };
    const start = taskStart(task, timeZone);
    if (!start) {
      allDay.push({
        chip: shared,
        end: task.startDate.add({ days: 1 }),
        start: task.startDate,
      });
      continue;
    }
    const end = start.add({ minutes: task.durationMinutes });
    timed.push({
      block: {
        ...shared,
        end: instantString(end),
        start: instantString(start),
      },
      end,
      start,
    });
  }
  return { allDay, timed };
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
  const events = eventItems(calendars, timeZone);
  const dated = taskItems(tasks, timeZone);
  const allDay = [...events.allDay, ...dated.allDay];
  const { compare } = Temporal.ZonedDateTime;
  const timed = [...events.timed, ...dated.timed].sort(
    (a, b) => compare(a.start, b.start) || compare(a.end, b.end)
  );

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
          .filter(({ end, start }) => touchesDay(start, end, day, timeZone))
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
          const start = taskStart(task, timeZone);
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
