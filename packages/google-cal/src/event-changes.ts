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

/** The same clock times and length, starting on the day `on` is. */
export function startingOn(
  { start, end }: { end: EventTime; start: EventTime },
  on: EventTime
) {
  const zone = start.timeZone ?? on.timeZone ?? "UTC";
  const local = (dateTime: string) =>
    Temporal.Instant.from(dateTime).toZonedDateTimeISO(zone);
  const day = ({ date, dateTime }: EventTime) =>
    dateTime
      ? local(dateTime).toPlainDate()
      : Temporal.PlainDate.from(date ?? "");
  const days = day(start).until(day(on));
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

const moment = ({ date, dateTime }: EventTime) =>
  date ?? Date.parse(dateTime ?? "");

export function isSameTime(
  a: Pick<Event, "end" | "start">,
  b: Pick<Event, "end" | "start">
) {
  return moment(a.start) === moment(b.start) && moment(a.end) === moment(b.end);
}

/**
 * The events among `events` that a save of `edited` changes, as they'll be. In
 * a series each day keeps its date. "all" leaves a day that was changed on its
 * own; "following" makes a new series from `master`, where it's like the rest.
 * Only `edited` with a new repeat, or on another day: the rest is up to the rule.
 */
export function eventsWithChanges(
  events: Event[],
  edited: Event,
  changes: EventChanges,
  scope: RecurrenceScope,
  master = edited
): Event[] {
  const saved = withChanges(edited, changes);
  if (
    scope === "this" ||
    !edited.recurringEventId ||
    changes.recurrence !== undefined ||
    !isSameTime(startingOn(saved, edited.start), saved)
  ) {
    return [saved];
  }
  const planned = ({ originalStartTime, start }: Event) => {
    const { date, dateTime } = originalStartTime ?? start;
    return Date.parse(dateTime ?? date ?? "");
  };
  const days = events.filter(
    (event) =>
      event.recurringEventId === edited.recurringEventId &&
      (scope === "all" || planned(event) >= planned(edited))
  );
  // From its first day on is the whole series.
  if (scope === "following" && planned(edited) > planned(master)) {
    const series = withChanges({ ...master, recurrence: undefined }, changes);
    return days.map(({ id, originalStartTime, recurringEventId, start }) => ({
      ...series,
      ...startingOn(series, originalStartTime ?? start),
      id,
      originalStartTime,
      recurringEventId,
    }));
  }
  const texts = ["colorId", "description", "location", "summary"] as const;
  const isLike = (event: Event, one: Event) =>
    texts.every(
      (text) => changes[text] === undefined || event[text] === one[text]
    ) &&
    (!changes.start || isSameTime(startingOn(one, event.start), event));
  return days
    .filter((event) => isLike(event, edited) || isLike(event, master))
    .map((event) => ({
      ...withChanges(event, changes),
      ...(changes.start && startingOn(saved, event.start)),
    }));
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
  const isTimeKept =
    isSameTime(event, current) &&
    !(isNewRepeat && start.timeZone !== current.start.timeZone);
  return {
    colorId: text(event.colorId),
    conferenceData,
    description: text(event.description),
    location: text(event.location),
    recurrence,
    summary: text(event.summary),
    ...(isTimeKept
      ? {}
      : {
          end: inZone(end, current.end),
          start: inZone(start, current.start),
        }),
  };
}
