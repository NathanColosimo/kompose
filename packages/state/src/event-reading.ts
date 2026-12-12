import {
  deadlineEndsRepeat,
  resolveFields,
  startNamesNoDay,
  titleWithout,
} from "@kompose/task-parser/fields";
import type { ParsedTask } from "@kompose/task-parser/parser";
import type { TaskRecurrence } from "@kompose/task-parser/recurrence";
import type { Label, Span } from "@kompose/task-parser/spans";
import { readWhen } from "@kompose/task-parser/when";
import { Temporal } from "temporal-polyfill";
import {
  eventSpans,
  titleInWhen,
  titleWithoutSpans,
} from "./event-title-spans";
import type { EventRecurrencePattern } from "./google-event-recurrence";
import {
  buildGoogleEventRecurrenceRule,
  recurrenceUntilValue,
  weekdayCodeOf,
} from "./google-event-recurrence";

type Weekday = Extract<TaskRecurrence, { freq: "WEEKLY" }>["byDay"][number];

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

const WEEKDAY_ORDER: Weekday[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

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
  const weekday = WEEKDAY_ORDER[rule.day - 1];
  // A fifth weekday may have rolled into the following month.
  if (
    weekday !== weekdayCodeOf(start) ||
    rule.nths.some((nth) => nth > 5) ||
    !rule.nths.some((nth) =>
      nth === -1
        ? start.day + 7 > start.daysInMonth
        : nth === Math.ceil(start.day / 7)
    )
  ) {
    return null;
  }
  return buildGoogleEventRecurrenceRule({
    byDay: rule.nths.map((nth) => `${nth}${weekday}`),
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
function daysInARow(read: ParsedTask, spans: Span[]) {
  const repeat = read.recurrence;
  if (
    repeat?.freq !== "WEEKLY" ||
    repeat.interval !== 1 ||
    repeat.count ||
    read.startTime ||
    repeat.byDay.length < 2 ||
    spans.some(({ label }) => label === "R")
  ) {
    return null;
  }
  const days = new Set(repeat.byDay);
  // The day before the first isn't in the run; in a whole week ("mon-sun"),
  // the first is the first named.
  const named = FIRST_WEEKDAY_PATTERN.exec(
    spans.map((span) => (span.label === "S" ? span.text : "")).join(" ")
  )?.groups?.day?.toUpperCase();
  const first =
    days.size === 7
      ? WEEKDAY_ORDER.indexOf(named as Weekday)
      : WEEKDAY_ORDER.findIndex(
          (day, index) =>
            days.has(day) && !days.has(WEEKDAY_ORDER.at(index - 1) ?? day)
        );
  const inARow = Array.from(
    { length: days.size },
    (_, offset) => WEEKDAY_ORDER[(first + offset) % 7]
  ).every((day) => day && days.has(day));
  return first >= 0 && inARow ? { count: days.size, weekday: first + 1 } : null;
}

/** "until 5" from `start`, in minutes: to the first such time after it. */
function untilMinutes(until: Span, start: Temporal.PlainTime) {
  const time = readWhen(until.text).phrase.time;
  if (!time) {
    return null;
  }
  let hour = time.hour;
  if (time.meridiem === "pm" && hour < 12) {
    hour += 12;
  } else if (time.meridiem === "am" && hour === 12) {
    hour = 0;
  }
  const from = Temporal.PlainDate.from("2000-01-01").toPlainDateTime(start);
  let end = from.with({ hour: hour % 24, minute: time.minute });
  // A bare "5" is whichever 5 comes next.
  const step = time.meridiem === null ? 12 : 24;
  while (Temporal.PlainDateTime.compare(end, from) <= 0) {
    end = end.add({ hours: step });
  }
  return from.until(end).total("minutes");
}

/**
 * The event `read` says, for a slot that starts on `slot.day` at
 * `slot.time`. `text` is the title as typed, when `read` is of it; the
 * title is then read as an event's (see `eventSpans`). A repeat with no
 * start of its own counts from the slot's day, not from today, and so does
 * a time alone ("Call at 9am") when that day isn't today. Read before any
 * chip is taken off, so taking off the repeat leaves the day it gave.
 */
export function readOnDay(
  read: ParsedTask,
  slot: { day: Temporal.PlainDate; time: Temporal.PlainTime | null },
  /** In the app's time zone. */
  now: Temporal.ZonedDateTime,
  text?: string
): ParsedTask {
  const event =
    text === undefined
      ? { allDay: false, spans: read.spans, until: null }
      : eventSpans(read.spans, text);
  const { spans } = event;
  const labels = new Set(spans.map((span) => span.label));
  const dayStart = slot.day.toZonedDateTime(now.timeZoneId);
  const repeatsFromDay = labels.has("R") && !labels.has("S");
  // Today, a time already past still means tomorrow.
  const timeOnDay =
    labels.has("S") &&
    !slot.day.equals(now.toPlainDate()) &&
    startNamesNoDay(spans, dayStart, text);
  const from = repeatsFromDay || timeOnDay ? dayStart : now;
  let reading: ParsedTask =
    text === undefined && from === now
      ? read
      : { ...read, ...resolveFields({ now: from, spans, text }), spans };
  if (event.allDay) {
    reading = { ...reading, allDay: true, startTime: null };
  }
  const row = daysInARow(reading, spans);
  if (row) {
    const today = from.toPlainDate();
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
  const start = reading.startTime ?? slot.time;
  const minutes =
    event.until && start && !reading.durationMinutes
      ? untilMinutes(event.until, start)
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
 * The title as typed without the words read. For a title the model read
 * wholly as when ("Lunch at 12pm", "Daily standup 9am"), the words in it
 * that don't change when. Without the typed text, as the spans put it
 * together, the filler included ("OOO").
 */
function titleOf(
  spans: Span[],
  dropped: Label[],
  now: Temporal.ZonedDateTime,
  text?: string
) {
  if (text === undefined) {
    return titleWithout(
      spans.map(
        (span): Span => (span.label === "F" ? { ...span, label: "T" } : span)
      ),
      dropped,
      text
    );
  }
  // The spans are an event's already, from `readOnDay`.
  const labels = new Set(dropped);
  const title = titleWithoutSpans(text, spans, labels);
  const [whole] = spans.filter((span) => labels.has(span.label));
  return title || (whole ? titleInWhen(whole, now) : "");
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
  const startDate = read.startDate ?? initial.startDate;
  const rule = read.recurrence
    ? repeatRule(read.recurrence, startDate, timeZone)
    : monthlyWeekdayRule(read);
  const dropped: Label[] = ["S", "M"];
  if (rule) {
    dropped.push("R");
    if (read.recurrence?.until && deadlineEndsRepeat(read.spans, text)) {
      dropped.push("U");
    }
  }
  const title = titleOf(
    read.spans,
    dropped,
    initial.startDate.toZonedDateTime(timeZone),
    text
  );
  if (!title) {
    return { draft: initial, title: null };
  }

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
