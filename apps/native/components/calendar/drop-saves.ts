import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { eventTimeZone } from "@kompose/state/google-event-recurrence";
import type { EventTime } from "@kompose/state/google-event-times";
import { withEditedTime } from "@kompose/state/google-event-times";
import { Temporal } from "temporal-polyfill";
import type { BlockChange } from "./block-drag";
import {
  allDayDates,
  carriedTimes,
  changedTimes,
  EVENT_FROM_ROW_MINUTES,
} from "./block-drag";

/**
 * `was` is the block it was taken as: a timed one's times, or an all-day
 * bar's day, the one the finger took it by. The times are the ones the
 * event editor's "All day" switch sends.
 */
export function eventDropTimes(
  event: GoogleEvent,
  was:
    | { date: Temporal.PlainDate }
    | { end: Temporal.ZonedDateTime; start: Temporal.ZonedDateTime },
  by: BlockChange,
  timeZone: string
) {
  const firstDay =
    "date" in was
      ? Temporal.PlainDate.from(event.start.date ?? was.date)
      : was.start.toPlainDate();
  const save = (start: EventTime, end: EventTime, day: Temporal.PlainDate) => ({
    dateMoved: !day.equals(firstDay),
    end: withEditedTime(event.end, end),
    start: withEditedTime(event.start, start),
  });
  if (by.allDay) {
    const days =
      "date" in was
        ? {
            end: Temporal.PlainDate.from(event.end.date ?? was.date),
            start: firstDay,
          }
        : allDayDates(was.start, was.end);
    const start = days.start.add({ days: by.days });
    return save(
      { date: start.toString() },
      { date: days.end.add({ days: by.days }).toString() },
      start
    );
  }
  const dropped = carriedTimes(
    "date" in was ? { day: was.date, length: EVENT_FROM_ROW_MINUTES } : was,
    by,
    timeZone
  );
  // An event keeps its own zone, which Google repeats a series in.
  const zone = eventTimeZone(event, timeZone);
  const at = (time: Temporal.ZonedDateTime) => ({
    dateTime: time.toInstant().toString(),
    timeZone: zone,
  });
  return save(at(dropped.start), at(dropped.end), dropped.start.toPlainDate());
}

/**
 * `was` is its block's times and the start of its part on the day the
 * finger took it on, or its all-day bar's day. Into the tray it loses its
 * day and time, as the web's drop on its sidebar does. A move changes only
 * the start and a dragged end only the length, so "This and following"
 * keeps the rest of each later occurrence.
 */
export function taskDropFields(
  was:
    | { date: Temporal.PlainDate }
    | {
        end: Temporal.ZonedDateTime;
        segmentStart: Temporal.ZonedDateTime;
        start: Temporal.ZonedDateTime;
      },
  change: BlockChange,
  timeZone: string
) {
  if (change.tray) {
    return { startDate: null, startTime: null };
  }
  if (change.allDay) {
    const day = "date" in was ? was.date : was.segmentStart.toPlainDate();
    return { startDate: day.add({ days: change.days }), startTime: null };
  }
  if ("date" in was) {
    const { start } = carriedTimes(
      { day: was.date, length: 0 },
      change,
      timeZone
    );
    return { startDate: start.toPlainDate(), startTime: start.toPlainTime() };
  }
  return timedDropFields(was, change);
}

/**
 * A split task's block, moved or resized in the hours. Null for a drop in
 * the all-day row or the tray: a block always has a day and a time, and
 * unscheduling one session isn't a thing. Its worked minutes stay.
 */
export function blockDropFields(
  was: { end: Temporal.ZonedDateTime; start: Temporal.ZonedDateTime },
  change: BlockChange
) {
  return change.tray || change.allDay ? null : timedDropFields(was, change);
}

function timedDropFields(
  was: { end: Temporal.ZonedDateTime; start: Temporal.ZonedDateTime },
  change: BlockChange
) {
  const dragged = changedTimes(was.start, was.end, change, "ignore");
  return {
    ...(change.days !== 0 || change.minutes !== 0
      ? {
          startDate: dragged.start.toPlainDate(),
          startTime: dragged.start.toPlainTime(),
        }
      : {}),
    ...(change.lengthen === 0
      ? {}
      : {
          durationMinutes: dragged.end
            .since(dragged.start)
            .total({ unit: "minutes" }),
        }),
  };
}
