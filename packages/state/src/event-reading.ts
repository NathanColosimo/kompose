import { deadlineEndsRepeat, resolveFields } from "@kompose/task-parser/fields";
import type { ParsedTask } from "@kompose/task-parser/parser";
import type { TaskRecurrence } from "@kompose/task-parser/recurrence";
import type { Label } from "@kompose/task-parser/spans";
import { readWhen, untilMinutes } from "@kompose/task-parser/when";
import { Temporal } from "temporal-polyfill";
import { titleWithoutSpans } from "./event-title";
import { eventSpans } from "./event-title-spans";
import type { EventRecurrencePattern } from "./google-event-recurrence";
import {
  buildGoogleEventRecurrenceRule,
  lastWeekdayOf,
  recurrenceUntilValue,
  WEEKDAY_CODES,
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

/** Google can repeat on the last Friday, even though a task can only
 * keep its first occurrence. Leave unsupported bounds in the title. */
function monthlyWeekdayRule(read: ParsedTask) {
  const repeats = read.spans.filter(({ label }) => label === "R");
  const [span] = repeats;
  const start = read.startDate;
  if (
    !span ||
    repeats.length !== 1 ||
    !start ||
    read.dueDate ||
    read.spans.some(({ label }) => label === "U")
  ) {
    return null;
  }
  const { repeat } = readWhen(span.text).phrase;
  const rule = repeat?.monthRule;
  if (
    !(repeat && rule?.repeats) ||
    typeof rule.day !== "number" ||
    repeat.until ||
    repeat.span ||
    repeat.unsupported
  ) {
    return null;
  }
  // A fifth weekday may have rolled into the following month.
  const position = Math.ceil(start.day / 7);
  if (
    rule.day !== start.dayOfWeek ||
    rule.nths.some((nth) => nth > 5) ||
    !(
      rule.nths.includes(position) ||
      (rule.nths.includes(-1) && lastWeekdayOf(start))
    )
  ) {
    return null;
  }
  return buildGoogleEventRecurrenceRule({
    byDay: rule.nths.map((nth) => `${nth}${weekdayCodeOf(start)}`),
    end: repeat.count
      ? { count: repeat.count, type: "count" }
      : { type: "none" },
    freq: "MONTHLY",
    interval: repeat.interval,
    monthDays: [],
  });
}

const FIRST_WEEKDAY_PATTERN = /\b(?<day>mo|tu|we|th|fr|sa|su)/iu;

/**
 * "Conference wed-fri", "out monday and tuesday", "mon to wed next week":
 * days in a row named with no time and no repeat word are one stretch of
 * whole days, not a weekly repeat. Their first weekday (1 is Monday), and
 * how many.
 */
function daysInARow({ recurrence: repeat, spans, startTime }: ParsedTask) {
  if (
    repeat?.freq !== "WEEKLY" ||
    repeat.interval !== 1 ||
    repeat.count ||
    startTime ||
    repeat.byDay.length < 2 ||
    spans.some(({ label }) => label === "R")
  ) {
    return null;
  }
  const days = new Set<string>(repeat.byDay);
  // In a whole week ("mon-sun"), the first day is the first named.
  if (days.size === 7) {
    const schedule = spans
      .filter((span) => span.label === "S")
      .map((span) => span.text)
      .join(" ");
    const named =
      FIRST_WEEKDAY_PATTERN.exec(schedule)?.groups?.day?.toUpperCase();
    const first = WEEKDAY_CODES.indexOf(named ?? "");
    return first < 0 ? null : { count: 7, weekday: first + 1 };
  }
  // A single run has exactly one day whose predecessor is absent.
  const starts = WEEKDAY_CODES.filter(
    (day, index) =>
      days.has(day) && !days.has(WEEKDAY_CODES.at(index - 1) ?? day)
  );
  return starts.length === 1 && starts[0]
    ? { count: days.size, weekday: WEEKDAY_CODES.indexOf(starts[0]) + 1 }
    : null;
}

/**
 * Apply event conventions to the model's spans before removing chips.
 * Taking off a repeat must leave the start day it supplied.
 */
export function readOnDay(
  read: ParsedTask,
  slot: Pick<EventTimes, "startDate" | "startTime">,
  now: Temporal.ZonedDateTime
): ParsedTask {
  const { text } = read;
  const event = eventSpans(read.spans, text);
  const { spans } = event;
  const fields = resolveFields({
    now,
    spans,
    text,
    defaultDay: slot.startDate,
  });
  let reading = { ...read, ...fields, spans };
  if (event.allDay) {
    reading = { ...reading, allDay: true, startTime: null };
  }
  const row = daysInARow(reading);
  if (row) {
    const today = now.toPlainDate();
    const startDate = today.add({
      days: (row.weekday - today.dayOfWeek + 7) % 7,
    });
    reading = {
      ...reading,
      allDay: true,
      dueDate: startDate.add({ days: row.count - 1 }),
      recurrence: null,
      startDate,
    };
  }
  const start = reading.startTime ?? slot.startTime;
  const minutes =
    event.until && start && !reading.durationMinutes
      ? untilMinutes(event.until.text, start)
      : null;
  if (event.until && minutes) {
    reading = {
      ...reading,
      durationMinutes: minutes,
      spans: [...reading.spans, { ...event.until, label: "M" as const }].sort(
        (a, b) => a.start - b.start
      ),
    };
  }
  return reading;
}

/**
 * When an event from `start` ends: after the length read, else on the last
 * day read at the hour it started ("Trip fri 4pm to mon"), else after the
 * slot's length. A deadline ("send it by mon") isn't when it ends.
 */
function endOf(
  read: ParsedTask,
  start: Temporal.PlainDateTime,
  slot: Temporal.Duration
) {
  if (read.durationMinutes !== null) {
    return start.add({ minutes: read.durationMinutes });
  }
  const last = read.dueDate;
  return last &&
    !read.spans.some((span) => span.label === "U") &&
    Temporal.PlainDate.compare(last, start.toPlainDate()) > 0
    ? last.toPlainDateTime(start.toPlainTime())
    : start.add(slot);
}

/** Before a deadline. Before the last day it's "until", "to" or a dash. */
const DEADLINE_CUE = /\b(?:by|before|due)\s*$/iu;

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
  const startDate = read.startDate ?? initial.startDate;
  const rule = read.recurrence
    ? repeatRule(read.recurrence, startDate, timeZone)
    : monthlyWeekdayRule(read);
  const dropped = new Set<Label>(["S", "M"]);
  if (rule) {
    dropped.add("R");
    if (read.recurrence?.until && deadlineEndsRepeat(read.spans, read.text)) {
      dropped.add("U");
    }
  }
  const title = titleWithoutSpans(read, dropped, initial.startDate, timeZone);
  if (!title) {
    return { draft: initial, title: null };
  }

  const recurrence = rule ? [rule] : initial.recurrence;
  if (read.allDay) {
    const isDeadline = read.spans.some(
      ({ label, start: at }) =>
        label === "U" && DEADLINE_CUE.test(read.text.slice(0, at))
    );
    const last = isDeadline ? startDate : (read.dueDate ?? startDate);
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
  const start = startDate.toPlainDateTime(read.startTime ?? initial.startTime);
  const end = endOf(
    read,
    start,
    initial.startDate
      .toPlainDateTime(initial.startTime)
      .until(initial.endDate.toPlainDateTime(initial.endTime))
  );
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
