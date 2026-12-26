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

/** The same start time and length, on the day `on` is. */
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
  // In hours, so an end over a clock change keeps the length.
  const shift = start.dateTime
    ? local(start.dateTime).until(local(start.dateTime).add(days))
    : days;
  const move = (time: EventTime): EventTime =>
    time.dateTime
      ? {
          ...time,
          dateTime: local(time.dateTime)
            .add(shift)
            .toString({ timeZoneName: "never" }),
        }
      : { ...time, date: day(time).add(days).toString() };
  return { end: move(end), start: move(start) };
}

const moment = ({ date, dateTime }: EventTime) =>
  date ?? Date.parse(dateTime ?? "");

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
    recurrence,
    summary: text(event.summary),
    ...(isSameTime
      ? {}
      : {
          end: inZone(end, current.end),
          start: inZone(start, current.start),
        }),
  };
}
