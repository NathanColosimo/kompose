import {
  deadlineEndsRepeat,
  prepareSpans,
  resolveFields,
  startNamesNoDay,
  titleWithout,
} from "@kompose/task-parser/fields";
import type { ParsedTask } from "@kompose/task-parser/parser";
import type { TaskRecurrence } from "@kompose/task-parser/recurrence";
import type { Label } from "@kompose/task-parser/spans";
import { Temporal } from "temporal-polyfill";
import { titleWithoutSpans } from "./event-title";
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
 * Moving the start in either picker also moves the end. Until the user
 * edits the end, derive all of it from the latest reading. Keeping even
 * just the old clock can add a day when the new range crosses midnight.
 */
export function mergeEventEdits<
  T extends Partial<Record<keyof EventTimes | "endMoment", unknown>>,
>(edits: Partial<T>, changed: Partial<T>): Partial<T> {
  if (
    (changed.startDate || changed.startTime) &&
    !("allDay" in changed || "endDate" in edits || "endTime" in edits)
  ) {
    const { endDate, endTime, endMoment, ...manual } = changed;
    return { ...edits, ...manual };
  }
  return { ...edits, ...changed };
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
  timeZone: string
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
    spans,
    ...resolveFields({
      now: dayStart,
      spans: read.spans,
      text: read.text,
    }),
  };
}

/**
 * `initial` with the day, time, length and repeat read from its title, and
 * the title without them. A reading that leaves no title isn't one, and `title` is null: "Lunch"
 * alone is the title, not noon.
 */
export function readEventTitle<Draft extends EventTimes>(
  initial: Draft,
  read: ParsedTask | null,
  timeZone: string
): { draft: Draft; title: string | null } {
  if (!read) {
    return { draft: initial, title: null };
  }
  const dropped = new Set<Label>(["S", "M"]);
  if (read.recurrence) {
    dropped.add("R");
    if (read.recurrence.until && deadlineEndsRepeat(read.spans, read.text)) {
      dropped.add("U");
    }
  }
  const title = titleWithoutSpans(read, dropped, initial.startDate, timeZone);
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
