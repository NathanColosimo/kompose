import {
  normalizeGoogleColors,
  resolveGoogleEventColors,
} from "@kompose/google-cal/colors";
import { eventTitle } from "@kompose/google-cal/event-title";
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

/**
 * Where the calendar puts a Google event: in the all-day row when it has
 * dates and no times (the end date is exclusive), on the grid when both ends
 * are times. Null for an event it can't place.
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

type CalendarItems = Pick<WidgetSnapshot, "allDay" | "blocks">;

/** The events the calendar shows today in its all-day row, and on its grid. */
function eventItems(
  calendars: SnapshotCalendar[],
  now: Temporal.ZonedDateTime
): CalendarItems {
  const today = now.toPlainDate();
  const items: CalendarItems = { allDay: [], blocks: [] };
  for (const { accountId, calendar, colors, events } of calendars) {
    const palette = normalizeGoogleColors(colors).event;
    for (const event of events) {
      const span = isDeclined(event)
        ? null
        : googleEventSpan(event, now.timeZoneId);
      if (!span) {
        continue;
      }
      const shared = {
        color:
          resolveGoogleEventColors({
            calendarBackgroundColor: calendar.backgroundColor,
            colorId: event.colorId,
            palette,
          }).background ?? null,
        kind: "event" as const,
        title: eventTitle(event),
      };
      if (!span.allDay) {
        items.blocks.push({
          ...shared,
          end: instantString(span.end),
          id: `${accountId}:${calendar.id}:${event.id}`,
          location: event.location?.trim() || null,
          meeting: extractMeetingLink(event),
          start: instantString(span.start),
        });
      } else if (
        Temporal.PlainDate.compare(span.start, today) <= 0 &&
        Temporal.PlainDate.compare(today, span.end) < 0
      ) {
        items.allDay.push(shared);
      }
    }
  }
  return items;
}

/** The tasks the same way: today's open ones with no time, and timed ones. */
function taskItems(
  tasks: TaskSelectDecoded[],
  now: Temporal.ZonedDateTime
): CalendarItems {
  const window = snapshotWindow(now);
  const items: CalendarItems = { allDay: [], blocks: [] };
  for (const task of tasks) {
    const shared = {
      color: taskTagSwatch(task.tags) ?? null,
      kind: "task" as const,
      title: task.title,
    };
    const start = taskStart(task, now.timeZoneId);
    if (!start) {
      if (task.status !== "done" && task.startDate?.equals(now.toPlainDate())) {
        items.allDay.push(shared);
      }
      continue;
    }
    const block = {
      ...shared,
      done: task.status === "done",
      end: instantString(start.add({ minutes: task.durationMinutes })),
      id: task.id,
      start: instantString(start),
    };
    // The same fixed-width UTC strings as the window, so they compare as text.
    if (block.end > window.timeMin && block.start < window.timeMax) {
      items.blocks.push(block);
    }
  }
  return items;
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
  const events = eventItems(calendars, now);
  const dated = taskItems(tasks, now);
  const context = { now, timeZone, today };
  const sections = tasks.map(
    (task) => deriveTaskPresentation(task, context).section
  );

  return {
    allDay: [...events.allDay, ...dated.allDay],
    blocks: [...events.blocks, ...dated.blocks].sort(
      (a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end)
    ),
    days: Array.from({ length: SNAPSHOT_DAYS }, (_, index) => {
      const day = today.add({ days: index });
      return {
        date: day.toString(),
        openTaskCount: tasks.filter(
          (task) => task.status !== "done" && task.startDate?.equals(day)
        ).length,
      };
    }),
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
