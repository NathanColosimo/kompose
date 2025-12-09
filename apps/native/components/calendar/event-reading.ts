import type { EventRecurrencePattern } from "@kompose/state/google-event-recurrence";
import {
  buildGoogleEventRecurrenceRule,
  recurrenceUntilValue,
  weekdayCodeOf,
} from "@kompose/state/google-event-recurrence";
import {
  deadlineEndsRepeat,
  resolveFields,
  titleWithout,
} from "@kompose/task-parser/fields";
import type { ParsedTask } from "@kompose/task-parser/parser";
import type { TaskRecurrence } from "@kompose/task-parser/recurrence";
import type { Label } from "@kompose/task-parser/spans";
import { Temporal } from "temporal-polyfill";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";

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
 * A repeat with no start of its own counts from `day`, not from today. Read
 * before any chip is taken off, so taking off the repeat leaves the day it
 * gave.
 */
export function readOnDay(
  read: ParsedTask,
  day: Temporal.PlainDate,
  timeZone: string,
  text?: string
): ParsedTask {
  const labels = new Set(read.spans.map((span) => span.label));
  if (!labels.has("R") || labels.has("S")) {
    return read;
  }
  return {
    ...read,
    ...resolveFields({
      now: day.toZonedDateTime(timeZone),
      spans: read.spans,
      text,
    }),
  };
}

/**
 * `text` is the title as typed, when `read` is of it. A reading that leaves
 * no title isn't one, and `title` is null: "Lunch" alone is the title, not
 * noon.
 */
export function readEventTitle(
  initial: EventDraft,
  read: ParsedTask | null,
  timeZone: string,
  text?: string
): { draft: EventDraft; title: string | null } {
  if (!(read && initial.startTime && initial.endTime)) {
    return { draft: initial, title: null };
  }
  const dropped: Label[] = ["S", "M"];
  if (read.recurrence) {
    dropped.push("R");
    if (read.recurrence.until && deadlineEndsRepeat(read.spans, text)) {
      dropped.push("U");
    }
  }
  const title = titleWithout(read.spans, dropped, text);
  if (!title) {
    return { draft: initial, title: null };
  }

  const minutes =
    read.durationMinutes ??
    initial.startDate
      .toPlainDateTime(initial.startTime)
      .until(initial.endDate.toPlainDateTime(initial.endTime))
      .total("minutes");
  const start = (read.startDate ?? initial.startDate).toPlainDateTime(
    read.startTime ?? initial.startTime
  );
  const end = start.add({ minutes });
  const rule = read.recurrence
    ? repeatRule(read.recurrence, start.toPlainDate(), timeZone)
    : null;
  return {
    draft: {
      ...initial,
      endDate: end.toPlainDate(),
      endTime: end.toPlainTime(),
      recurrence: rule ? [rule] : initial.recurrence,
      startDate: start.toPlainDate(),
      startTime: start.toPlainTime(),
    },
    title,
  };
}
