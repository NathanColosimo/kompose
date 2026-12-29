import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import type { AllDayGoogleEvent } from "@kompose/state/day-items";
import { eventTimeZone } from "@kompose/state/google-event-recurrence";
import type { EventTime } from "@kompose/state/google-event-times";
import {
  EVENT_FROM_ROW_MINUTES,
  withEditedTime,
} from "@kompose/state/google-event-times";
import { Temporal } from "temporal-polyfill";
import type { BlockChange } from "./block-drag";
import { allDayDates, carriedTimes, changedTimes } from "./block-drag";

export interface AllDayEventDrag extends AllDayGoogleEvent {
  /** The day the finger took the bar by, which can be later than `date`. */
  grabbedDate: Temporal.PlainDate;
}

/** Use the same times as the event editor's "All day" switch. */
export function eventDropTimes(
  event: GoogleEvent,
  was:
    | Pick<AllDayEventDrag, "date" | "grabbedDate">
    | { end: Temporal.ZonedDateTime; start: Temporal.ZonedDateTime },
  by: BlockChange,
  timeZone: string
) {
  const firstDay = "date" in was ? was.date : was.start.toPlainDate();
  const save = (start: EventTime, end: EventTime, day: Temporal.PlainDate) => ({
    dateMoved: !day.equals(firstDay),
    end: withEditedTime(event.end, end),
    start: withEditedTime(event.start, start),
  });
  if (by.allDay) {
    const days =
      "date" in was
        ? {
            end: Temporal.PlainDate.from(event.end.date ?? was.grabbedDate),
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
      ? { day: was.grabbedDate, length: EVENT_FROM_ROW_MINUTES }
      : was,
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
