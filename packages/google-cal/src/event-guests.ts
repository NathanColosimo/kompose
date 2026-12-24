import type { Event as GoogleEvent, GuestChanges } from "./schema";
import { GuestChangesSchema } from "./schema";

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

const QUOTED = /"[^"]*"/gu;
const LAST_NAME_FIRST = /(?<=^|[,;>\t\n])[^,;<>@\t\n]*,[^,;<>@\t\n]*(?=<)/gu;
const BETWEEN_GUESTS = /[,;>\t\n]/u;
const SPACES = /\s+/u;

/**
 * The addresses in typed or pasted text, and the text that isn't one. A mail
 * app copies people as `"Chen, Maya" <maya@example.com>`, some without the
 * quotes. A spreadsheet can put the address itself in quotes.
 */
export function readGuestEmails(text: string) {
  const emails = new Set<string>();
  const rest: string[] = [];
  const withoutNames = text
    .replace(QUOTED, (quoted) =>
      quoted.includes("@") ? quoted.slice(1, -1) : ""
    )
    .replace(LAST_NAME_FIRST, "");
  for (const part of withoutNames.split(BETWEEN_GUESTS)) {
    const words = part
      .slice(part.lastIndexOf("<") + 1)
      .toLowerCase()
      .split(SPACES)
      .filter(Boolean);
    const read = GuestChangesSchema.shape.add.safeParse(words);
    if (read.success) {
      for (const email of read.data) {
        emails.add(email);
      }
    } else {
      rest.push(part.trim());
    }
  }
  return { emails: [...emails], rest: rest.join(", ") };
}

export const ENDS_ADDRESS = /[,;]\s*$/u;
export const SEVERAL_WORDS = /[\s,;]/u;
/** In an address, not in a name beside it. */
const NOT_ASCII = /[^ -~](?=\S*@)|(?<=@\S*)[^ -~]/u;

export function guestProblem(text: string) {
  const { rest } = readGuestEmails(text);
  const letter = NOT_ASCII.exec(rest);
  if (letter) {
    return `Can't use “${letter[0]}” in an address: ${rest}`;
  }
  return rest && `Not an email address: ${rest}`;
}

/** The guests as changed in a form that isn't saved yet. */
export interface GuestEdit extends Pick<GuestChanges, "add" | "remove"> {
  /** Typed but not entered. */
  text: string;
}

export const NO_GUEST_EDIT: GuestEdit = { add: [], remove: [], text: "" };

/** Enters the addresses in `text`; the rest stays in the field. */
export function enterGuests(
  edit: GuestEdit,
  text: string,
  attendees: GoogleEvent["attendees"]
): GuestEdit {
  const { emails, rest } = readGuestEmails(text);
  const known = new Set([
    ...edit.add,
    ...(attendees ?? []).map(({ email }) => email?.toLowerCase()),
  ]);
  return {
    add: [...edit.add, ...emails.filter((email) => !known.has(email))],
    // One taken off and then typed again stays.
    remove: edit.remove.filter(
      (email) => !emails.includes(email.toLowerCase())
    ),
    text: rest,
  };
}

/** The guests Google has, with the changes made to them. */
export function withGuestChanges(
  attendees: GoogleEvent["attendees"],
  { add, remove }: Pick<GuestChanges, "add" | "remove">
): EventGuest[] {
  const kept = (attendees ?? []).filter(
    ({ email }) => !(email && remove.includes(email))
  );
  const invited = new Set(kept.map(({ email }) => email?.toLowerCase()));
  return [
    ...kept,
    ...add.filter((email) => !invited.has(email)).map((email) => ({ email })),
  ];
}

/** Google lists rooms as guests too. */
export function eventPeople(attendees: GoogleEvent["attendees"]): EventGuest[] {
  return (attendees ?? []).filter((guest) => !guest.resource);
}

/** The user's own event, with someone else invited. */
export function hasGuestsToEmail(
  event: Pick<GoogleEvent, "attendees" | "organizer"> | undefined
): boolean {
  return (
    event?.organizer?.self === true &&
    eventPeople(event.attendees).some((guest) => !guest.self)
  );
}

/**
 * Sent when there is anyone to email, also with nobody added or removed: with
 * no `sendUpdates`, Google emails the guests who don't use Google Calendar.
 */
export function guestChanges(
  { add, remove }: GuestEdit,
  event: GoogleEvent | undefined
): GuestChanges | undefined {
  if (add.length || hasGuestsToEmail(event)) {
    // "none" until the user is asked, which a color alone doesn't do.
    return { add, remove, sendUpdates: "none" };
  }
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
