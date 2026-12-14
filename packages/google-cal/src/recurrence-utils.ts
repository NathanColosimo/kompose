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
  const baseRule = recurrence[0];
  if (!baseRule) {
    return recurrence;
  }

  // UNTIL is inclusive and must have the same date form as DTSTART.
  // A date-only occurrence parses at UTC midnight, so the preceding
  // second also gives the previous calendar day in every server zone.
  const before = new Date(occurrenceStart.getTime() - 1000).toISOString();
  const untilIso = (
    allDay ? before.slice(0, 10) : before.replace(STRIP_MILLIS_SUFFIX, "Z")
  ).replace(STRIP_TIME_SEPARATORS, "");

  // COUNT and UNTIL are mutually exclusive per RFC 5545 — strip COUNT before adding UNTIL.
  const withoutCountOrUntil = baseRule
    .replace(COUNT_REGEX, "")
    .replace(UNTIL_REGEX, "");
  const nextRule = `${withoutCountOrUntil};UNTIL=${untilIso}`;

  return [nextRule, ...recurrence.slice(1)];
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
