import {
  formatAllDayWhen,
  formatEventWhen,
  moveEventStart,
} from "@kompose/state/temporal-utils";
import { Temporal } from "temporal-polyfill";
import type {
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";

export function withEventEdits(
  base: EventDraft,
  given: EventEdits,
  /** The zone the form shows (and picks) times in. */
  timeZone: string
): EventDraft {
  const edits = withEndDay(base, given);
  const draft = { ...base, ...edits };
  if (base.mode === "create" && (edits.startDate || edits.startTime)) {
    const next = {
      date: edits.startDate,
      time: !base.allDay && edits.startTime ? edits.startTime : undefined,
    };
    // A slot or a title sets the end by the clock. Where that isn't its real
    // length (over a DST change), and for all day, it moves by the clock too.
    const moved =
      !draft.allDay && lengthIn(base, timeZone) === lengthIn(base, "UTC")
        ? moveDraftStart(base, next, timeZone)
        : { endMoment: undefined, ...moveEventStart(base, next) };
    draft.endDate = edits.endDate ?? moved.endDate;
    if (edits.endTime === undefined && !base.allDay) {
      draft.endTime = moved.endTime;
    }
    // An end set by hand isn't the one that moved with the start.
    if (
      moved.endTime &&
      draft.endTime?.equals(moved.endTime) &&
      draft.endDate.equals(moved.endDate)
    ) {
      draft.endMoment ??= moved.endMoment;
    }
  }
  const endDate =
    Temporal.PlainDate.compare(draft.endDate, draft.startDate) < 0
      ? draft.startDate
      : draft.endDate;
  const { end, start } = draftMoments({ ...draft, endDate }, timeZone);
  // In the hour a DST change repeats, an end can look early and not be.
  const endsEarlyThatDay =
    !draft.allDay &&
    draft.startTime !== null &&
    draft.endTime !== null &&
    endDate.equals(draft.startDate) &&
    Temporal.PlainTime.compare(draft.endTime, draft.startTime) < 0 &&
    Temporal.ZonedDateTime.compare(end, start) < 0;
  return {
    ...draft,
    endDate,
    endTime: endsEarlyThatDay ? draft.startTime : draft.endTime,
  };
}

/** `edits` with the day `endDays` puts the end on, unless the title says it. */
function withEndDay(base: EventDraft, { endDays, ...edits }: EventEdits) {
  const allDayTitle = base.allDay && edits.allDay !== false;
  if (allDayTitle || endDays?.titleDays !== wholeDays(base)) {
    return edits;
  }
  const startDate = edits.startDate ?? base.startDate;
  return { ...edits, endDate: startDate.add({ days: endDays.days }) };
}

/**
 * `draft` with its start moved, and its end with it. A timed event keeps its
 * length in real time, so over a clock change too; an all-day one its days.
 */
export function moveDraftStart(
  draft: EventDraft,
  next: { date?: Temporal.PlainDate; time?: Temporal.PlainTime },
  timeZone: string
): EventDraft {
  const moved = draft.allDay
    ? moveEventStart({ ...draft, startTime: null }, { date: next.date })
    : moveEventStart(
        { ...draft, ...draftMoments(draft, timeZone) },
        next,
        timeZone
      );
  const { endDate, startDate, startTime } = moved;
  if (!(moved.start && moved.end)) {
    return { ...draft, endDate, startDate };
  }
  // Put back at the time it opened with, the start is the event's own again.
  const { start } = draftMoments({ ...draft, startDate, startTime }, timeZone);
  const end = start.add(moved.start.until(moved.end));
  return {
    ...draft,
    endDate: end.toPlainDate(),
    endMoment: end.toInstant(),
    endTime: end.toPlainTime(),
    startDate,
    startTime,
  };
}

/** A timed start or end: an instant, in the zone the event keeps. */
interface TimedTime {
  dateTime: string;
  timeZone: string;
}

/**
 * An all-day event's dates (the end exclusive), or a timed one's instants.
 * `allDay` tells them apart; a save sends only `start` and `end`.
 */
export type DraftTimes =
  | { allDay: true; end: { date: string }; start: { date: string } }
  | { allDay: false; end: TimedTime; start: TimedTime };

/** A Google start or end as loaded. */
interface SourceTime {
  date?: string | null;
  dateTime?: string | null;
}

type DraftClock = Pick<
  EventDraft,
  "allDay" | "endDate" | "endMoment" | "endTime" | "startDate" | "startTime"
>;

/**
 * When a timed draft starts and ends. In the hour a DST change repeats, its
 * dates and times alone could mean either half, so one that still reads as
 * the end a move gave it, or as the event had it, is that instant.
 */
function draftMoments(
  draft: DraftClock & { sourceEvent?: { end: SourceTime; start: SourceTime } },
  /** The zone the form shows (and picks) times in. */
  timeZone: string
) {
  const at = (
    date: Temporal.PlainDate,
    time: Temporal.PlainTime,
    known: (Temporal.Instant | string | null | undefined)[]
  ) => {
    const clock = date.toPlainDateTime(time);
    const moments = known.flatMap((instant) =>
      instant ? Temporal.Instant.from(instant).toZonedDateTimeISO(timeZone) : []
    );
    return (
      moments.find((moment) => moment.toPlainDateTime().equals(clock)) ??
      clock.toZonedDateTime(timeZone)
    );
  };
  return {
    end: at(draft.endDate, draft.endTime ?? DEFAULT_END_TIME, [
      draft.endMoment,
      draft.sourceEvent?.end.dateTime,
    ]),
    start: at(draft.startDate, draft.startTime ?? DEFAULT_START_TIME, [
      draft.sourceEvent?.start.dateTime,
    ]),
  };
}

/** How long a timed draft lasts, in ms. In UTC, that's by its clock alone. */
function lengthIn(draft: EventDraft, timeZone: string) {
  const { end, start } = draftMoments(draft, timeZone);
  return end.epochMilliseconds - start.epochMilliseconds;
}

/** The whole days a draft lasts: none for one that only runs past midnight. */
export function wholeDays(draft: EventDraft) {
  return Math.floor(lengthIn(draft, "UTC") / (24 * 60 * 60 * 1000));
}

/**
 * A draft's start and end as Google takes them: dates for an all-day event
 * (the end exclusive), else instants in the event's zone.
 */
export function draftTimes(
  draft: DraftClock,
  /** The zone the form shows (and picks) times in. */
  appTimeZone: string,
  /** The zone the event keeps (`eventTimeZone`). */
  eventZone: string,
  /** The event's own start and end, when editing one. */
  source?: { end: SourceTime; start: SourceTime }
): DraftTimes {
  if (draft.allDay) {
    return {
      allDay: true,
      end: { date: draft.endDate.add({ days: 1 }).toString() },
      start: { date: draft.startDate.toString() },
    };
  }
  const { end, start } = draftMoments(
    { ...draft, sourceEvent: source },
    appTimeZone
  );
  return {
    allDay: false,
    end: { dateTime: end.toInstant().toString(), timeZone: eventZone },
    start: { dateTime: start.toInstant().toString(), timeZone: eventZone },
  };
}

/** The times a timed draft with none takes (an all-day event made timed). */
export const DEFAULT_START_TIME = Temporal.PlainTime.from("09:00");
export const DEFAULT_END_TIME = Temporal.PlainTime.from("10:00");

export function describeWhen(draft: EventDraft, timeZone: string): string {
  if (draft.allDay || !(draft.startTime && draft.endTime)) {
    return formatAllDayWhen(draft.startDate, draft.endDate);
  }
  return formatEventWhen(
    draft.startDate.toZonedDateTime({ plainTime: draft.startTime, timeZone }),
    draft.endDate.toZonedDateTime({ plainTime: draft.endTime, timeZone })
  );
}
