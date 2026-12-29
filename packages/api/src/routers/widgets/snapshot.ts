import {
  normalizeGoogleColors,
  resolveGoogleEventColors,
} from "@kompose/google-cal/colors";
import { eventReply } from "@kompose/google-cal/event-guests";
import { googleEventSpan } from "@kompose/google-cal/event-span";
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
import type { TaskFilter } from "../task/client";
import type { Task } from "../task/contract";
import {
  byOverdue,
  byStartTime,
  deriveTaskPresentation,
  sortSection,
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
 * The tasks to read for a snapshot: every open one, and the done ones it can
 * show. Those were finished today, or have a block that ends today or later. A
 * block of up to 24 hours can start two dates back: at 11:59 PM before a day
 * when the clocks go forward. A longer one can start on any date.
 */
export function snapshotTaskFilter(now: Temporal.ZonedDateTime): TaskFilter {
  return {
    OR: [
      { status: { ne: "done" } },
      { completedAt: { gte: now.startOfDay().toInstant() } },
      { startDate: { gte: now.toPlainDate().subtract({ days: 2 }) } },
      { durationMinutes: { gt: 24 * 60 } },
      // Every stored day of a repeat, shown or not, in the same read as its
      // rule. The rule makes a day again, as open, unless that day is known to
      // be stored, and an edit can land between two reads.
      { seriesMasterId: { isNotNull: true } },
    ],
  };
}

const taskStart = (task: Task, timeZone: string) =>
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
      // The apps strike a declined invitation through. A widget has no room
      // for what isn't happening, so it leaves it out.
      const span =
        eventReply(event) === "declined"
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
function taskItems(tasks: Task[], now: Temporal.ZonedDateTime): CalendarItems {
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
      ...(task.blocks.length > 0 && { canExtend: false }),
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
  tasks: Task[];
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
    tasks: TODAY_SECTION_ORDER.flatMap((section) => {
      const listed = tasks.filter((_, index) => sections[index] === section);
      if (section === "planned") {
        listed.sort(byStartTime);
      } else if (section === "overdue") {
        sortSection(listed, byOverdue);
      }
      return listed.map((task) => {
        const start = taskStart(task, timeZone);
        return {
          color: taskTagSwatch(task.tags) ?? null,
          durationMinutes: task.durationMinutes,
          id: task.id,
          section,
          start: start ? instantString(start) : null,
          title: task.title,
        };
      });
    }),
    timeZone,
  };
}
