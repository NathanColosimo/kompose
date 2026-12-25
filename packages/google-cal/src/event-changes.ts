import { Temporal } from "temporal-polyfill";
import type {
  CreateEvent,
  Event,
  EventChanges,
  RecurrenceScope,
} from "./schema";

type EventTime = Event["start"];

/** The event as it is with `changes` saved. */
export function withChanges(event: Event, changes: EventChanges): Event {
  const changed = Object.entries(changes)
    .filter(([, value]) => value !== undefined)
    .map(([field, value]) => [field, value ?? undefined]);
  return { ...event, ...Object.fromEntries(changed) };
}

const dayIn = ({ date, dateTime }: EventTime, zone: string) =>
  dateTime
    ? Temporal.Instant.from(dateTime).toZonedDateTimeISO(zone).toPlainDate()
    : Temporal.PlainDate.from(date ?? "");

/** The same clock times and length, starting `after` days from the day `on` is. */
export function startingOn(
  { start, end }: { end: EventTime; start: EventTime },
  on: EventTime,
  after = 0
) {
  const zone = start.timeZone ?? on.timeZone ?? "UTC";
  const local = (dateTime: string) =>
    Temporal.Instant.from(dateTime).toZonedDateTimeISO(zone);
  const day = (time: EventTime) => dayIn(time, zone);
  const days = day(start).until(day(on).add({ days: after }));
  const move = (time: EventTime): EventTime =>
    time.dateTime
      ? {
          ...time,
          dateTime: local(time.dateTime)
            .add(days)
            .toString({ timeZoneName: "never" }),
        }
      : { ...time, date: day(time).add(days).toString() };
  return { end: move(end), start: move(start) };
}

const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const RULE_DAYS = /BYDAY=[^;]+/u;
const RULE_END = /UNTIL=|COUNT=/u;
const RULE_UNTIL = /UNTIL=(?<until>[^;]+)/u;

/**
 * How a weekly series goes along when one of its meetings moves to another day.
 * Undefined when that would be a guess: it repeats on several days or by more
 * than one rule, or an end date could cut off its last meeting.
 */
export function movedSeries(
  { recurrence = [], start }: Pick<Event, "recurrence" | "start">,
  meeting: Pick<Event, "originalStartTime" | "start">,
  changes: Pick<EventChanges, "recurrence" | "start">
) {
  const [rule = "", ...others] = recurrence.filter(
    (line) => !line.startsWith("EXDATE")
  );
  const to = changes.start;
  if (
    !to ||
    changes.recurrence !== undefined ||
    !to.date !== !start.date ||
    others.length > 0 ||
    !rule.includes("FREQ=WEEKLY") ||
    RULE_END.test(rule)
  ) {
    return;
  }
  const zone = to.timeZone ?? start.timeZone ?? "UTC";
  const day = dayIn(to, zone);
  const from = dayIn(meeting.originalStartTime ?? meeting.start, zone);
  const byDay = (date: Temporal.PlainDate) =>
    `BYDAY=${WEEKDAYS[date.dayOfWeek - 1]}`;
  // Google names the day. Without one it's the day of the first meeting.
  const named = RULE_DAYS.exec(rule)?.[0] ?? byDay(from);
  // A series can start on another day than its rule names. Every two weeks,
  // its days counted from there could fall in the other weeks.
  const isOnItsDay = [from, dayIn(start, zone)].every(
    (date) => byDay(date) === named
  );
  // Back on its own day, a meeting moved by hand leaves the series as it is.
  const { days } = from.until(day);
  return isOnItsDay && days !== 0 && !day.equals(dayIn(meeting.start, zone))
    ? {
        days,
        recurrence: recurrence.map((line) =>
          line === rule ? rule.replace(named, byDay(day)) : line
        ),
      }
    : undefined;
}

const moment = ({ date, dateTime }: EventTime) =>
  date ?? Date.parse(dateTime ?? "");

const LINE_ZONE = /TZID=(?<zone>[^;]+)/u;
const LAST_COLON = /:(?=[^:]*$)/u;

/** The line that leaves a meeting out of its series. */
export function exceptionLine({ date, dateTime, timeZone }: EventTime) {
  if (date) {
    return `EXDATE;VALUE=DATE:${date.replaceAll("-", "")}`;
  }
  const zone = timeZone ?? "UTC";
  const time = Temporal.Instant.from(dateTime ?? "")
    .toZonedDateTimeISO(zone)
    .toPlainDateTime()
    .toString({ smallestUnit: "second" });
  return `EXDATE;TZID=${zone}:${time.replaceAll(/[-:]/gu, "")}`;
}

/**
 * A line of a series' recurrence for when its meetings go from `old` to `next`,
 * `after` days on: deleted ones stay deleted. A day that names no meeting, or
 * can't be read, stays as it is.
 */
function movedLine(
  line: string,
  old: Pick<Event, "end" | "start">,
  next: Pick<Event, "end" | "start">,
  after = 0
): string[] {
  // The name of its zone can have one too.
  const [name = "", days = ""] = line.split(LAST_COLON);
  if (!name.startsWith("EXDATE")) {
    return [line];
  }
  const zone = LINE_ZONE.exec(name)?.[1] ?? old.start.timeZone ?? "UTC";
  return days.split(",").map((day) => {
    try {
      const at = Temporal.ZonedDateTime.from(`${day}[${zone}]`);
      const named = day.includes("T")
        ? { dateTime: at.toInstant().toString() }
        : { date: at.toPlainDate().toString() };
      const { start } = startingOn(old, named);
      if (moment(start) === moment(named)) {
        return exceptionLine(startingOn(next, start, after).start);
      }
    } catch {
      // One that can't be read, such as in a zone named by Windows.
    }
    return `${name}:${day}`;
  });
}

/** Whether a rule's days include one: as "MO", "1MO" or "-1MO", or by its date. */
function hasDay(rule: string, day: Temporal.PlainDate) {
  const weekday = `${WEEKDAYS[day.dayOfWeek - 1]}`;
  const fromEnd = day.daysInMonth - day.day + 1;
  const names = [
    weekday,
    `${Math.ceil(day.day / 7)}${weekday}`,
    `-${Math.ceil(fromEnd / 7)}${weekday}`,
    `${day.day}`,
    `-${fromEnd}`,
  ];
  return rule.split(";").every((part) => {
    const [key, days = ""] = part.split("=");
    return (
      !key?.endsWith("DAY") ||
      days.split(",").some((name) => names.includes(name))
    );
  });
}

/**
 * What a series, or the rest of one, gets from a save of one of its meetings.
 * From a meeting on, it starts on the day that one was put on, if its rule has
 * that day or the save sets a new rule. Otherwise it starts on the meeting's
 * own day in the series. "Entire series" keeps its day. The days left out of
 * the series go along.
 */
export function seriesChanges(
  master: Pick<Event, "end" | "recurrence" | "start">,
  meeting: Pick<Event, "originalStartTime" | "start">,
  changes: EventChanges,
  scope: "all" | "following"
): EventChanges {
  const { end, start } = changes;
  // One that no longer repeats is alone from now on, on the day it was put.
  const isAlone = scope === "following" && changes.recurrence === null;
  if (isAlone || !(start && end)) {
    return changes;
  }
  const own = meeting.originalStartTime ?? meeting.start;
  const zone = start.timeZone ?? master.start.timeZone ?? "UTC";
  const day = dayIn(start, zone);
  const moved = movedSeries(master, meeting, changes);
  const follows =
    scope === "following" &&
    (changes.recurrence || master.recurrence?.every((r) => hasDay(r, day)));
  const days = moved?.days ?? (follows ? dayIn(own, zone).until(day).days : 0);
  const { recurrence = moved?.recurrence ?? master.recurrence } = changes;
  const lines = recurrence
    // A week on, a weekly series has the same days as before.
    ?.flatMap((line) =>
      movedLine(line, master, { end, start }, (moved?.days ?? 0) % 7)
    )
    // Where the meeting was put, there is one again.
    .filter((line) => line !== exceptionLine(start))
    // It ends with the same meeting as before, at that one's new time. An end
    // from a new repeat stays, unless the meeting was put after it.
    .map((line) => {
      const until = RULE_UNTIL.exec(line)?.[1];
      if (!until) {
        return line;
      }
      try {
        const ends: EventTime = until.includes("T")
          ? { dateTime: `${Temporal.Instant.from(until)}`, timeZone: zone }
          : { date: `${Temporal.PlainDate.from(until)}` };
        if (changes.recurrence && moment(ends) >= moment(start)) {
          return line;
        }
        const last = startingOn(master, ends).start;
        // Before that day's meeting, it ends with the day before.
        const after = moment(last) > moment(ends) ? days - 1 : days;
        const to = startingOn({ end, start }, last, after).start;
        // It still does. At that meeting's very hour, a new repeat with a
        // later one would cut it off.
        if (after === 0 && moment(to) <= moment(ends)) {
          return line;
        }
        return line.replace(
          until,
          (to.date ?? `${Temporal.Instant.from(to.dateTime ?? "")}`).replaceAll(
            /[-:]/gu,
            ""
          )
        );
      } catch {
        // One that can't be read stays as it is.
        return line;
      }
    });
  return {
    ...changes,
    ...(lines &&
      String(lines) !== String(master.recurrence) && { recurrence: lines }),
    ...startingOn({ end, start }, scope === "all" ? master.start : own, days),
  };
}

/**
 * The changes in a save from an app older than `EventChanges`. It sends one
 * event whole, without the fields that were cleared; and a series' changed
 * fields, but always a time. That's `current`'s, unless it was edited.
 */
export function changesFromEvent(
  event: CreateEvent,
  scope: RecurrenceScope,
  current: Event
): EventChanges {
  const leftOut = scope === "this" ? null : undefined;
  const text = (value: string | undefined) =>
    value === undefined ? leftOut : value || null;
  const { conferenceData, end, recurrence, start } = event;
  // An event keeps its own zone, where the editors show a repeat's days: the
  // web sends its calendar's. One that never repeated can have none, or UTC.
  const isNewRepeat =
    scope === "this" &&
    Boolean(recurrence?.length) &&
    [undefined, "UTC"].includes(current.start.timeZone);
  const inZone = (time: EventTime, { timeZone }: EventTime) =>
    timeZone && time.dateTime && !isNewRepeat ? { ...time, timeZone } : time;
  const isSameTime =
    moment(start) === moment(current.start) &&
    moment(end) === moment(current.end) &&
    !(isNewRepeat && start.timeZone !== current.start.timeZone);
  return {
    colorId: text(event.colorId),
    conferenceData,
    description: text(event.description),
    location: text(event.location),
    // Some send an empty one for a series they leave repeating.
    recurrence: recurrence?.length ? recurrence : undefined,
    summary: text(event.summary),
    ...(isSameTime
      ? {}
      : {
          end: inZone(end, current.end),
          start: inZone(start, current.start),
        }),
  };
}
