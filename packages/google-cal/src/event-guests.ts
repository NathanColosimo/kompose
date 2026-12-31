import type { Event as GoogleEvent } from "./schema";

export type EventGuest = NonNullable<GoogleEvent["attendees"]>[number];

const ANSWERS = ["accepted", "declined", "tentative"] as const;

export type EventReply = (typeof ANSWERS)[number] | "needsAction";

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
  return (
    ANSWERS.find((answer) => answer === self.responseStatus) ?? "needsAction"
  );
}

type EventWithGuests = Pick<GoogleEvent, "attendees" | "organizer">;

function invitationReply(event: EventWithGuests) {
  // Google leaves `self` out of the organizer unless it is true.
  return event.organizer?.self ? null : eventReply(event);
}

export function isInvitation(event: EventWithGuests): boolean {
  return invitationReply(event) !== null;
}

/**
 * Also with "guests can modify", and when only a group the user is in was
 * invited. An imported event can have another organizer and no guests. On a
 * shared calendar the calendar itself organizes what is added there.
 */
export function isOthersMeeting(event: EventWithGuests | undefined): boolean {
  return Boolean(
    event?.attendees?.length && event.organizer && !event.organizer.self
  );
}

/** Google lists rooms as guests too. */
export function eventPeople(attendees: GoogleEvent["attendees"]): EventGuest[] {
  return (attendees ?? []).filter((guest) => !guest.resource);
}

/** Google's `responseStatus` values, in words. */
const ANSWERED: Record<string, string> = {
  accepted: "Going",
  declined: "Not going",
  tentative: "Maybe",
};

export function guestAnswer(guest: EventGuest) {
  return guest.organizer
    ? "Organizer"
    : (ANSWERED[guest.responseStatus ?? ""] ?? "No answer");
}

/** On a shared calendar the reply belongs to its owner. */
export function invitationAnswer(
  event: EventWithGuests | undefined,
  ownCalendar: boolean
) {
  const reply = ownCalendar && event ? invitationReply(event) : null;
  return reply === null ? null : (ANSWERED[reply] ?? "Not answered");
}
