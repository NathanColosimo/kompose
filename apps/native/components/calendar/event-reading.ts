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
 * A read repeat as Google's rule for a timed event starting on `start`.
 * Days that are the start's own are left to it, as the Repeat rows leave
 * them, so moving the start moves the series.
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
 * A new event's draft with what the model read in its typed title, and the
 * title that leaves: "Standup every weekday 9am 15m" is "Standup" from 9:00
 * to 9:15, repeating Monday to Friday. What wasn't read stays as `initial`
 * has it, the length included. `text` is the title as typed, when `read` is
 * of it.
 *
 * Only what an event has a field for is read: the start, the length and a
 * repeat. Everything else stays in the title as words, and so does a repeat
 * the model couldn't resolve ("first Monday of every month").
 *
 * A reading that leaves no title isn't one, and `title` is null: "Lunch"
 * alone is the title, not noon.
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
  // A repeat with no start of its own counts from the day the sheet opened
  // on, not from today: "every 2 weeks" typed in Thursday's slot repeats on
  // Thursdays from that one.
  const labels = new Set(read.spans.map((span) => span.label));
  const fields =
    labels.has("R") && !labels.has("S")
      ? resolveFields({
          now: initial.startDate.toZonedDateTime(timeZone),
          spans: read.spans,
          text,
        })
      : read;

  const dropped: Label[] = ["S", "M"];
  if (fields.recurrence) {
    dropped.push("R");
    if (fields.recurrence.until && deadlineEndsRepeat(read.spans, text)) {
      dropped.push("U");
    }
  }
  const title = titleWithout(read.spans, dropped, text);
  if (!title) {
    return { draft: initial, title: null };
  }

  const minutes =
    fields.durationMinutes ??
    initial.startDate
      .toPlainDateTime(initial.startTime)
      .until(initial.endDate.toPlainDateTime(initial.endTime))
      .total("minutes");
  const start = (fields.startDate ?? initial.startDate).toPlainDateTime(
    fields.startTime ?? initial.startTime
  );
  const end = start.add({ minutes });
  const rule = fields.recurrence
    ? repeatRule(fields.recurrence, start.toPlainDate(), timeZone)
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
