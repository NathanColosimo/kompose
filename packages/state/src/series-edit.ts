import type {
  Event as GoogleEvent,
  RecurrenceScope,
} from "@kompose/google-cal/schema";
import type { EventTime } from "./google-event-times";
import type { UpdateGoogleEventInput } from "./hooks/use-google-event-mutations";

/** The fields an editor sends for an event, as it builds them from its form. */
interface EditedFields {
  colorId?: string;
  conferenceData?: GoogleEvent["conferenceData"];
  description?: string;
  end: EventTime;
  location?: string;
  start: EventTime;
  summary: string;
}

/** Send only edited details so an occurrence's own values stay local. */
export function seriesEditFields(params: {
  edited: EditedFields;
  occurrence: GoogleEvent;
}): Omit<EditedFields, "summary"> & { summary?: string } {
  const { edited, occurrence } = params;
  const textChange = (
    next: string | undefined,
    previous: string | undefined
  ) =>
    (next?.trim() ?? "") === (previous?.trim() ?? "")
      ? undefined
      : (next?.trim() ?? "");
  return {
    colorId: textChange(edited.colorId, occurrence.colorId),
    conferenceData:
      JSON.stringify(edited.conferenceData) ===
      JSON.stringify(occurrence.conferenceData)
        ? undefined
        : edited.conferenceData,
    description: textChange(edited.description, occurrence.description),
    end: edited.end,
    location: textChange(edited.location, occurrence.location),
    start: edited.start,
    summary: textChange(edited.summary, occurrence.summary),
  };
}

/**
 * Whether a save of an event with guests asks about emailing them. A color is
 * the user's own; guests see everything else. "This and following" makes a new
 * series, which guests get as a new invitation, also for a color.
 */
export function asksToEmailGuests(
  save: {
    calendarChanged?: object;
    patternChanged: boolean;
    variables: Pick<UpdateGoogleEventInput, "event" | "guests">;
  } | null,
  event: GoogleEvent | undefined,
  scope: RecurrenceScope
) {
  const guests = save?.variables.guests;
  if (!(save && event && guests)) {
    return false;
  }
  const { event: edited } = save.variables;
  const {
    colorId: _color,
    end,
    start,
    ...details
  } = seriesEditFields({
    edited: { ...edited, summary: edited.summary ?? "" },
    occurrence: event,
  });
  const at = ({ date, dateTime }: GoogleEvent["start"]) =>
    date ?? Date.parse(dateTime ?? "");
  return (
    scope === "following" ||
    save.calendarChanged !== undefined ||
    save.patternChanged ||
    guests.add.length > 0 ||
    guests.remove.length > 0 ||
    at(start) !== at(event.start) ||
    at(end) !== at(event.end) ||
    Object.values(details).some((detail) => detail !== undefined)
  );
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
