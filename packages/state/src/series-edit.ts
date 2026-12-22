import type {
  EventChanges,
  Event as GoogleEvent,
} from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import {
  parseGoogleEventRecurrenceRule,
  recurrenceEndDay,
  recurrenceUntilValue,
} from "./google-event-recurrence";
import type { EventTime } from "./google-event-times";

/** The fields an editor has for an event, as it builds them from its form. */
interface EventFields {
  colorId?: string;
  conferenceData?: GoogleEvent["conferenceData"];
  description?: string;
  end: EventTime;
  location?: string;
  /** Left out unless the user changed it. */
  recurrence?: string[];
  start: EventTime;
  summary: string;
}

/** All-day toggles change UNTIL's date form along with the event's start. */
export function eventWithRecurrenceEnd<
  T extends { recurrence?: string[]; start: EventTime },
>(event: T): T {
  if (!event.recurrence) {
    return event;
  }
  const allDay = Boolean(event.start.date);
  const timeZone = event.start.timeZone ?? Temporal.Now.timeZoneId();
  return {
    ...event,
    recurrence: event.recurrence.map((rule) => {
      const { end } = parseGoogleEventRecurrenceRule(rule);
      if (end.type !== "until" || (end.date.length === 8) === allDay) {
        return rule;
      }
      const day = recurrenceEndDay(end.date, timeZone);
      return day
        ? rule.replace(
            `UNTIL=${end.date}`,
            `UNTIL=${recurrenceUntilValue(day, allDay, timeZone)}`
          )
        : rule;
    }),
  };
}

/**
 * What an editor saves: only what was edited in it. The rest can have changed
 * elsewhere, or be one occurrence's own. `shown` is the form with no edits.
 */
export function eventChanges(
  shown: EventFields,
  edited: EventFields,
  saved:
    | Pick<GoogleEvent, "recurrence" | "recurringEventId" | "start">
    | undefined
): EventChanges {
  const isSeries = saved?.recurringEventId || saved?.recurrence?.length;
  const written = ({ end, start, ...fields }: EventFields) => ({
    ...fields,
    colorId: fields.colorId || null,
    description: fields.description?.trim() || null,
    location: fields.location?.trim() || null,
    recurrence: fields.recurrence?.length === 0 ? null : fields.recurrence,
    summary: fields.summary.trim() || null,
    // Google takes both ends of a time or neither.
    times: { end, start },
  });
  const before: Record<string, unknown> = {
    ...written(shown),
    // A new repeat needs a zone, which a single event's time can lack.
    ...(edited.recurrence &&
    !isSeries &&
    edited.start.timeZone !== saved?.start.timeZone
      ? { times: null }
      : {}),
  };
  const { times, ...changes } = Object.fromEntries(
    Object.entries(written(eventWithRecurrenceEnd(edited))).filter(
      ([field, value]) =>
        JSON.stringify(value) !== JSON.stringify(before[field])
    )
  ) as Partial<ReturnType<typeof written>>;
  return { ...changes, ...times };
}

/**
 * The saved event's rules, or its master's for an occurrence. A repeat
 * added in the draft does not make a one-off event a saved series.
 */
export function savedSeriesRecurrence(
  event: Pick<GoogleEvent, "recurrence">,
  masterRecurrence: string[] | null | undefined
): string[] {
  return event.recurrence?.length ? event.recurrence : (masterRecurrence ?? []);
}
