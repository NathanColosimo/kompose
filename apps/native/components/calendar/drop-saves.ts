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
 * What a drag dropped `event` as: its new start and end as Google takes
 * them, and whether its first day moved. `was` is the block it was taken
 * as: a timed one's times, or an all-day bar's day, the one the finger took
 * it by. Into the all-day row an all-day event moves by whole days, and a
 * timed one covers the days it was on; out of the row an all-day event is
 * an hour long. These are the times the event editor's "All day" switch
 * sends.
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
    "date" in was
      ? { day: was.date, length: EVENT_FROM_ROW_MINUTES }
      : { end: was.end, start: was.start, top: 0 },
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
 * What a task saves when a drag drops it. `was` is its block's times and
 * the start of its part on the day the finger took it on, or its all-day
 * bar's day. Into the all-day row it has the day under the finger and no
 * time; out of the row it starts at the slot it was dropped on and keeps
 * its length. A move in the hours changes only the start, and a dragged end
 * only the length, so a "This and following" change keeps the rest of each
 * later occurrence. A dragged start changes both.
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
  const dragged = changedTimes(was.start, was.end, change);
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
