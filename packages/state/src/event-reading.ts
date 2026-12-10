import {
  deadlineEndsRepeat,
  resolveFields,
  startNamesNoDay,
  titleWithout,
} from "@kompose/task-parser/fields";
import type { ParsedTask } from "@kompose/task-parser/parser";
import type { TaskRecurrence } from "@kompose/task-parser/recurrence";
import type { Label, Span } from "@kompose/task-parser/spans";
import { Temporal } from "temporal-polyfill";
import type { EventRecurrencePattern } from "./google-event-recurrence";
import {
  buildGoogleEventRecurrenceRule,
  recurrenceUntilValue,
  weekdayCodeOf,
} from "./google-event-recurrence";

/** When a new event happens: what typing its title can change. */
export interface EventTimes {
  allDay: boolean;
  endDate: Temporal.PlainDate;
  endTime: Temporal.PlainTime | null;
  recurrence: string[];
  startDate: Temporal.PlainDate;
  startTime: Temporal.PlainTime | null;
}

/**
 * Days that are the start's own are left out of the rule, as the Repeat
 * rows leave them, so moving the start moves the series.
 */
function repeatRule(
  repeat: TaskRecurrence,
  start: Temporal.PlainDate,
  timeZone: string
): string | null {
  let end: EventRecurrencePattern["end"] = { type: "none" };
  if (repeat.count) {
    end = { count: repeat.count, type: "count" };
  } else if (repeat.until) {
    end = {
      date: recurrenceUntilValue(
        Temporal.PlainDate.from(repeat.until),
        false,
        timeZone
      ),
      type: "until",
    };
  }
  const startsOnItsDay =
    repeat.freq === "WEEKLY" &&
    repeat.byDay.length === 1 &&
    repeat.byDay[0] === weekdayCodeOf(start);
  return buildGoogleEventRecurrenceRule({
    byDay: repeat.freq === "WEEKLY" && !startsOnItsDay ? repeat.byDay : [],
    end,
    freq: repeat.freq,
    interval: repeat.interval,
    monthDays:
      repeat.freq === "MONTHLY" && repeat.byMonthDay !== start.day
        ? [String(repeat.byMonthDay)]
        : [],
  });
}

/**
 * A repeat with no start of its own counts from `day`, not from today, and
 * a time alone ("Call at 9am") is on `day` when that isn't today. Read
 * before any chip is taken off, so taking off the repeat leaves the day it
 * gave.
 */
export function readOnDay(
  read: ParsedTask,
  day: Temporal.PlainDate,
  /** In the app's time zone. */
  now: Temporal.ZonedDateTime,
  text?: string
): ParsedTask {
  const labels = new Set(read.spans.map((span) => span.label));
  const dayStart = day.toZonedDateTime(now.timeZoneId);
  const repeatsFromDay = labels.has("R") && !labels.has("S");
  // Today, a time already past still means tomorrow.
  const timeOnDay =
    labels.has("S") &&
    !day.equals(now.toPlainDate()) &&
    startNamesNoDay(read.spans, dayStart, text);
  if (!(repeatsFromDay || timeOnDay)) {
    return read;
  }
  return {
    ...read,
    ...resolveFields({
      now: dayStart,
      spans: read.spans,
      text,
    }),
  };
}

/** "OOO dec 22 - jan 2": the filler is all the title there is. */
function titleOf(spans: Span[], dropped: Label[], text?: string) {
  return (
    titleWithout(spans, dropped, text) ||
    titleWithout(
      spans.map(
        (span): Span => (span.label === "F" ? { ...span, label: "T" } : span)
      ),
      dropped,
      text
    )
  );
}

/**
 * `initial` with the day, time, length and repeat read from its title, and
 * the title without them. `text` is the title as typed, when `read` is of
 * it. A reading that leaves no title isn't one, and `title` is null: "Lunch"
 * alone is the title, not noon.
 */
export function readEventTitle<Draft extends EventTimes>(
  initial: Draft,
  read: ParsedTask | null,
  timeZone: string,
  text?: string
): { draft: Draft; title: string | null } {
  const timed = initial.startTime && initial.endTime;
  if (!(read && (timed || read.allDay))) {
    return { draft: initial, title: null };
  }
  const dropped: Label[] = ["S", "M"];
  if (read.recurrence) {
    dropped.push("R");
    if (read.recurrence.until && deadlineEndsRepeat(read.spans, text)) {
      dropped.push("U");
    }
  }
  const title = titleOf(read.spans, dropped, text);
  if (!title) {
    return { draft: initial, title: null };
  }

  const startDate = read.startDate ?? initial.startDate;
  const rule = read.recurrence
    ? repeatRule(read.recurrence, startDate, timeZone)
    : null;
  const recurrence = rule ? [rule] : initial.recurrence;
  if (read.allDay) {
    const last = read.dueDate ?? startDate;
    return {
      draft: {
        ...initial,
        allDay: true,
        endDate:
          Temporal.PlainDate.compare(last, startDate) > 0 ? last : startDate,
        endTime: null,
        recurrence,
        startDate,
        startTime: null,
      },
      title,
    };
  }
  if (!(initial.startTime && initial.endTime)) {
    return { draft: initial, title: null };
  }
  const minutes =
    read.durationMinutes ??
    initial.startDate
      .toPlainDateTime(initial.startTime)
      .until(initial.endDate.toPlainDateTime(initial.endTime))
      .total("minutes");
  const start = startDate.toPlainDateTime(read.startTime ?? initial.startTime);
  const end = start.add({ minutes });
  return {
    draft: {
      ...initial,
      endDate: end.toPlainDate(),
      endTime: end.toPlainTime(),
      recurrence,
      startDate: start.toPlainDate(),
      startTime: start.toPlainTime(),
    },
    title,
  };
}
