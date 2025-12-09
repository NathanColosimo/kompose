import type {
  EventResponse,
  Event as GoogleEvent,
} from "@kompose/google-cal/schema";

export type EventGuest = NonNullable<GoogleEvent["attendees"]>[number];

export type EventReply = EventResponse | "needsAction";

const ANSWERS: readonly string[] = ["accepted", "declined", "tentative"];

/**
 * Null when the user isn't a guest. Google lists an event's organizer among
 * its guests too.
 */
export function eventReply(
  event: Pick<GoogleEvent, "attendees">
): EventReply | null {
  const self = event.attendees?.find((guest) => guest.self);
  if (!self) {
    return null;
  }
  // Google's API types the answer as a plain string.
  return ANSWERS.includes(self.responseStatus ?? "")
    ? (self.responseStatus as EventResponse)
    : "needsAction";
}

export function withEventReply<T extends Pick<GoogleEvent, "attendees">>(
  event: T,
  reply: EventReply
): T {
  return {
    ...event,
    attendees: event.attendees?.map((guest) =>
      guest.self ? { ...guest, responseStatus: reply } : guest
    ),
  };
}

export function isInvitation(
  event: Pick<GoogleEvent, "attendees" | "organizer">
): boolean {
  return eventReply(event) !== null && event.organizer?.self === false;
}

/** Google lists rooms as guests too. */
export function eventPeople(attendees: GoogleEvent["attendees"]): EventGuest[] {
  return (attendees ?? []).filter((guest) => !guest.resource);
}

const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u;

export function newGuestEmail(
  typed: string,
  guests: readonly EventGuest[]
): string | null {
  const email = typed.trim().toLowerCase();
  const invited = guests.some((guest) => guest.email?.toLowerCase() === email);
  return EMAIL.test(email) && !invited ? email : null;
}

export function guestsChanged(
  before: GoogleEvent["attendees"],
  after: GoogleEvent["attendees"]
): boolean {
  const emails = (guests: GoogleEvent["attendees"]) =>
    (guests ?? [])
      .map((guest) => guest.email?.toLowerCase() ?? "")
      .sort()
      .join("\n");
  return emails(before) !== emails(after);
}
