import type { Event as GoogleEvent } from "@kompose/google-cal/schema";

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
