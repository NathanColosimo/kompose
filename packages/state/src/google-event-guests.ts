import type {
  EventResponse,
  Event as GoogleEvent,
} from "@kompose/google-cal/schema";

export type EventGuest = NonNullable<GoogleEvent["attendees"]>[number];

/** A guest's answer to an invitation, or that they haven't given one. */
export type EventReply = EventResponse | "needsAction";

const ANSWERS: readonly string[] = ["accepted", "declined", "tentative"];

/**
 * The user's own answer to an event they are a guest of; null when they
 * aren't one. Google lists an event's organizer among its guests too.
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

/** `event` with the user's own answer changed. */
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

/**
 * Whether the event is someone else's that the user was invited to: one
 * they answer, and whose guests are its organizer's to change.
 */
export function isInvitation(
  event: Pick<GoogleEvent, "attendees" | "organizer">
): boolean {
  return eventReply(event) !== null && event.organizer?.self === false;
}

/** The people invited: rooms are invited as guests too, and aren't. */
export function eventPeople(attendees: GoogleEvent["attendees"]): EventGuest[] {
  return (attendees ?? []).filter((guest) => !guest.resource);
}

/** An email address a guest can be invited at, as Google accepts them. */
const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u;

/**
 * The address typed for a new guest, when it is one that can be added: a
 * whole email address that isn't on the list yet. Null otherwise.
 */
export function newGuestEmail(
  typed: string,
  guests: readonly EventGuest[]
): string | null {
  const email = typed.trim().toLowerCase();
  const invited = guests.some((guest) => guest.email?.toLowerCase() === email);
  return EMAIL.test(email) && !invited ? email : null;
}

/** Whether a save changes who is invited, whatever each has answered. */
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
