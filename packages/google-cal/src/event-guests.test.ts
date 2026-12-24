import { expect, test } from "bun:test";
import {
  eventPeople,
  eventReply,
  guestAnswer,
  invitationAnswer,
  isInvitation,
  isOwnCopy,
} from "./event-guests";

const organizer = { email: "priya@example.com", organizer: true };
const me = {
  email: "me@example.com",
  responseStatus: "needsAction",
  self: true,
};
const dana = { email: "dana@example.com", responseStatus: "accepted" };

test("a guest's change stays on their calendar, unless guests may change the event", () => {
  const theirs = { email: organizer.email };
  const lunch = { attendees: [organizer, me], organizer: theirs };
  expect(isOwnCopy(lunch)).toBe(true);
  expect(isOwnCopy({ ...lunch, guestsCanModify: true })).toBe(false);
  expect(isOwnCopy({ organizer: { self: true } })).toBe(false);
});

test("the user's answer is their own guest entry's, unanswered when Google has none", () => {
  expect(eventReply({ attendees: [organizer, me, dana] })).toBe("needsAction");
  expect(
    eventReply({ attendees: [{ ...me, responseStatus: "tentative" }] })
  ).toBe("tentative");
  expect(eventReply({ attendees: [{ email: me.email, self: true }] })).toBe(
    "needsAction"
  );
  // Not a guest: no guests at all, or only other people.
  expect(eventReply({})).toBeNull();
  expect(eventReply({ attendees: [organizer, dana] })).toBeNull();
});

test("an invitation is someone else's event the user is a guest of", () => {
  const theirs = { email: organizer.email };
  expect(isInvitation({ attendees: [organizer, me], organizer: theirs })).toBe(
    true
  );
  // The user's own event lists them as a guest too.
  expect(
    isInvitation({
      attendees: [{ ...me, organizer: true }, dana],
      organizer: { email: me.email, self: true },
    })
  ).toBe(false);
  // On someone's calendar the user can see, without being invited.
  expect(
    isInvitation({ attendees: [organizer, dana], organizer: theirs })
  ).toBe(false);
});

test("rooms aren't people", () => {
  const room = {
    email: "room-4a@resource.calendar.google.com",
    resource: true,
  };
  expect(eventPeople([organizer, room, dana])).toEqual([organizer, dana]);
  expect(eventPeople(undefined)).toEqual([]);
});

test("a shared calendar's reply is not the viewer's, and the organizer takes precedence", () => {
  const event = { attendees: [organizer, me], organizer };
  expect(invitationAnswer(event, false)).toBeNull();
  expect(invitationAnswer(event, true)).toBe("Not answered");
  expect(guestAnswer({ ...organizer, responseStatus: "accepted" })).toBe(
    "Organizer"
  );
  expect(guestAnswer({ email: "pat@example.com" })).toBe("Invited");
});
