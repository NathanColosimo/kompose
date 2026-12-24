import type { Event as GoogleEvent } from "./schema";

export type EventGuest = NonNullable<GoogleEvent["attendees"]>[number];

/** What an invitation can be answered with, in Google's words. */
export const EVENT_ANSWERS = ["accepted", "tentative", "declined"] as const;

export type EventAnswer = (typeof EVENT_ANSWERS)[number];
export type EventReply = EventAnswer | "needsAction";

/** What the user answers with. A guest's answer reads "Going" (`guestAnswer`). */
export const ANSWER_WORDS: Record<EventAnswer, string> = {
  accepted: "Yes",
  declined: "No",
  tentative: "Maybe",
};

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
    EVENT_ANSWERS.find((answer) => answer === self.responseStatus) ??
    "needsAction"
  );
}

/** The event with the user's own answer changed. */
export function withEventReply(
  event: GoogleEvent,
  reply: EventReply
): GoogleEvent {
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
