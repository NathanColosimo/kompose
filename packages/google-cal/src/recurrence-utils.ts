import { RRuleTemporal } from "rrule-temporal";
import { Temporal } from "temporal-polyfill";
import type { CreateEvent, Event } from "./schema";

const STRIP_TIME_SEPARATORS = /[-:]/gu;
const STRIP_MILLIS_SUFFIX = /\.\d{3}Z$/u;
const UNTIL_REGEX = /;?UNTIL=[^;]+/u;
const COUNT_REGEX = /;?COUNT=[^;]+/u;

/**
 * A line of a series split at `split`, before and after. COUNT is how long
 * the whole series is, so the dates before the split come off it. A rule with
 * no dates left has ended by itself: it stays as it is, with null after.
 */
function splitLine(
  line: string,
  dtstart: Temporal.ZonedDateTime,
  split: Date,
  until: string
): [before: string, after: string | null] {
  if (!line.startsWith("RRULE:")) {
    return [line, line];
  }
  // COUNT and UNTIL are mutually exclusive per RFC 5545 — strip COUNT before adding UNTIL.
  const uncounted = line.replace(COUNT_REGEX, "");
  const before = `${uncounted.replace(UNTIL_REGEX, "")};UNTIL=${until}`;
  try {
    const rule = new RRuleTemporal({
      dtstart,
      rruleString: line,
      temporal: Temporal,
    });
    if (!rule.next(split, true)) {
      return [line, null];
    }
    if (uncounted === line) {
      return [before, line];
    }
    const left = rule
      .all()
      .filter((day) => day.epochMilliseconds >= split.getTime());
    return [before, `${uncounted};COUNT=${left.length}`];
  } catch {
    // One the library can't read still ends here, and goes on as it is.
    return [before, line];
  }
}

/**
 * The recurrence of a series that ends before `occurrenceStart`, and what each
 * of its lines is in the series that takes over from there.
 */
export function splitRecurrence(
  recurrence: string[],
  { date, dateTime, timeZone }: Event["start"],
  occurrenceStart: Date
) {
  const dtstart = dateTime
    ? Temporal.Instant.from(dateTime).toZonedDateTimeISO(timeZone ?? "UTC")
    : Temporal.PlainDate.from(date ?? "").toZonedDateTime("UTC");
  // UNTIL is inclusive and must have the same date form as DTSTART.
  // A date-only occurrence parses at UTC midnight, so the preceding
  // second also gives the previous calendar day in every server zone.
  const lastSecond = new Date(occurrenceStart.getTime() - 1000).toISOString();
  const until = (
    date
      ? lastSecond.slice(0, 10)
      : lastSecond.replace(STRIP_MILLIS_SUFFIX, "Z")
  ).replace(STRIP_TIME_SEPARATORS, "");
  // Google may list EXDATE lines first, and a series can have several rules.
  const lines = recurrence.map((line) =>
    splitLine(line, dtstart, occurrenceStart, until)
  );
  return {
    ended: lines.map(([before]) => before),
    rest: new Map(recurrence.map((line, i) => [line, lines[i]?.[1] ?? null])),
  };
}

/**
 * The recurrence of a series that goes from `old`'s time to `next`'s, without
 * the days that were deleted: those it leaves out already, and `deleted`. A
 * line that names another time than the series' hides nothing.
 */
export function withDeletedDays(
  recurrence: string[],
  deleted: Pick<Event, "originalStartTime">[],
  old: Event["start"],
  next: Event["start"]
) {
  // Without a rule they'd be left out of a single event.
  if (recurrence.length === 0) {
    return recurrence;
  }
  const timeZone = next.timeZone ?? old.timeZone ?? "UTC";
  const clock = ({ date, dateTime }: Event["start"]) =>
    dateTime
      ? Temporal.Instant.from(dateTime)
          .toZonedDateTimeISO(timeZone)
          .toPlainDateTime()
      : Temporal.PlainDateTime.from(date ?? "");
  // When the first event goes to another day, so do the others, unless the rule
  // names their days ("BYDAY=MO").
  const change = recurrence.some((line) => line.includes("BY"))
    ? clock(old).toPlainTime().until(clock(next).toPlainTime())
    : clock(old).until(clock(next));
  const without = (day: Temporal.PlainDateTime) => {
    const at = day
      .add(change)
      .toString({ smallestUnit: "second" })
      .replace(STRIP_TIME_SEPARATORS, "");
    return next.date
      ? `EXDATE;VALUE=DATE:${at.slice(0, 8)}`
      : `EXDATE;TZID=${timeZone}:${at}`;
  };
  return [
    ...recurrence.flatMap((line) => {
      const [name, days = ""] = line.split(":");
      return name === "EXDATE;VALUE=DATE" || name === `EXDATE;TZID=${timeZone}`
        ? days
            .split(",")
            .map((day) => without(Temporal.PlainDateTime.from(day)))
        : line;
    }),
    ...deleted.map(({ originalStartTime }) =>
      without(clock(originalStartTime ?? {}))
    ),
  ];
}

/**
 * The lines the new series gets, from the old ones or from an edit in the same
 * save. An edit keeps the COUNT of the rule it changes: the whole series'.
 */
export function recurrenceAfterSplit(
  lines: string[],
  rest: Map<string, string | null>
) {
  return lines.flatMap((line) => {
    if (rest.has(line)) {
      return rest.get(line) ?? [];
    }
    const count = COUNT_REGEX.exec(line)?.[0];
    // One that is still in the list isn't the one that was edited.
    const same = [...rest].find(
      ([before]) =>
        !lines.includes(before) && COUNT_REGEX.exec(before)?.[0] === count
    );
    const left = COUNT_REGEX.exec(same?.[1] ?? "")?.[0];
    return count && left ? line.replace(count, left) : line;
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
