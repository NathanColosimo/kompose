import { RRuleTemporal } from "rrule-temporal";
import { Temporal } from "temporal-polyfill";
import type { CreateEvent, Event } from "./schema";

const STRIP_TIME_SEPARATORS = /[-:]/gu;
const STRIP_MILLIS_SUFFIX = /\.\d{3}Z$/u;
const UNTIL_REGEX = /;?UNTIL=[^;]+/u;
const COUNT_REGEX = /;?COUNT=[^;]+/u;

export function truncateRecurrenceForFollowing(
  recurrence: string[],
  occurrenceStart: Date,
  allDay: boolean
): string[] {
  // UNTIL is inclusive and must have the same date form as DTSTART.
  // A date-only occurrence parses at UTC midnight, so the preceding
  // second also gives the previous calendar day in every server zone.
  const before = new Date(occurrenceStart.getTime() - 1000).toISOString();
  const untilIso = (
    allDay ? before.slice(0, 10) : before.replace(STRIP_MILLIS_SUFFIX, "Z")
  ).replace(STRIP_TIME_SEPARATORS, "");

  // Google may list EXDATE lines first, and a series can have several rules.
  return recurrence.map((line) => {
    if (!line.startsWith("RRULE:")) {
      return line;
    }
    // COUNT and UNTIL are mutually exclusive per RFC 5545 — strip COUNT before adding UNTIL.
    const endless = line.replace(COUNT_REGEX, "").replace(UNTIL_REGEX, "");
    return `${endless};UNTIL=${untilIso}`;
  });
}

/**
 * The recurrence of a new series that takes over at `occurrenceStart`. COUNT
 * is how long the whole series is, so the dates before the split come off it.
 */
export function recurrenceFromOccurrence(
  recurrence: string[],
  { date, dateTime, timeZone }: Event["start"],
  occurrenceStart: Date
): string[] {
  const dtstart = dateTime
    ? Temporal.Instant.from(dateTime).toZonedDateTimeISO(timeZone ?? "UTC")
    : Temporal.PlainDate.from(date ?? "").toZonedDateTime("UTC");
  return recurrence.map((line) => {
    if (!COUNT_REGEX.test(line)) {
      return line;
    }
    const left = new RRuleTemporal({
      dtstart,
      rruleString: line,
      temporal: Temporal,
    })
      .all()
      .filter((day) => day.epochMilliseconds >= occurrenceStart.getTime());
    return `${line.replace(COUNT_REGEX, "")};COUNT=${left.length}`;
  });
}

// Strip server-managed fields so create/update inputs stay valid.
export function sanitizeEventPayload(event: Event): CreateEvent {
  const {
    id: _id,
    htmlLink: _htmlLink,
    organizer: _organizer,
    recurringEventId: _recurringEventId,
    originalStartTime: _originalStartTime,
    ...rest
  } = event;
  return rest;
}
