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

/** Google keeps a guest's change on their own calendar, and tells nobody. */
export function isOwnCopy(
  event: Pick<GoogleEvent, "attendees" | "guestsCanModify" | "organizer">
): boolean {
  return isInvitation(event) && !event.guestsCanModify;
}

/** What a notice says of a change to one. */
export const OWN_COPY_ONLY = "Only on your calendar";

export function isInvitation(
  event: Pick<GoogleEvent, "attendees" | "organizer">
): boolean {
  // Google leaves `self` out of the organizer unless it is true.
  return eventReply(event) !== null && event.organizer?.self !== true;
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
    : (ANSWERED[guest.responseStatus ?? ""] ?? "Invited");
}

/** On a shared calendar the reply belongs to its owner. */
export function invitationAnswer(
  event: Pick<GoogleEvent, "attendees" | "organizer"> | undefined,
  ownCalendar: boolean
) {
  if (!(ownCalendar && event && isInvitation(event))) {
    return null;
  }
  return ANSWERED[eventReply(event) ?? ""] ?? "Not answered";
}
