import { expect, test } from "bun:test";
import {
  enterGuests,
  eventPeople,
  eventReply,
  guestAnswer,
  hasGuestsToEmail,
  invitationAnswer,
  isInvitation,
  NO_GUEST_EDIT,
  readGuestEmails,
} from "./event-guests";

const organizer = { email: "priya@example.com", organizer: true };
const me = {
  email: "me@example.com",
  responseStatus: "needsAction",
  self: true,
};
const dana = { email: "dana@example.com", responseStatus: "accepted" };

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

test("only the user's own event with someone else invited has guests to email", () => {
  const own = { email: me.email, self: true };
  const room = { email: "room@resource.calendar.google.com", resource: true };
  expect(hasGuestsToEmail({ attendees: [me, dana], organizer: own })).toBe(
    true
  );
  expect(hasGuestsToEmail({ attendees: [me, room], organizer: own })).toBe(
    false
  );
  expect(hasGuestsToEmail({ organizer: own })).toBe(false);
  expect(
    hasGuestsToEmail({
      attendees: [organizer, me, dana],
      organizer: { email: organizer.email },
    })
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

test("addresses are read from typed and pasted text, and the rest is kept to fix", () => {
  const read = (text: string) => {
    const { emails, rest } = readGuestEmails(text);
    return [...emails, `rest: ${rest}`];
  };
  expect(read(" Jo.Lee@Example.com ")).toEqual([
    "jo.lee@example.com",
    "rest: ",
  ]);
  // From a mail app, a column, and a line with spaces.
  expect(
    read('"Chen, Maya" <maya@example.com>; Leo Martins <leo@example.com>')
  ).toEqual(["maya@example.com", "leo@example.com", "rest: "]);
  expect(
    read("Chen, Maya <maya@example.com>, Martins, Leo <leo@example.com>")
  ).toEqual(["maya@example.com", "leo@example.com", "rest: "]);
  expect(read('"maya@example.com","leo@example.com"')).toEqual([
    "maya@example.com",
    "leo@example.com",
    "rest: ",
  ]);
  expect(read("a@example.com\nb@example.com c@example.com")).toEqual([
    "a@example.com",
    "b@example.com",
    "c@example.com",
    "rest: ",
  ]);
  // A slip isn't read as another person's address.
  expect(read("jo lee@example.com, jo@example, sam@example.com")).toEqual([
    "sam@example.com",
    "rest: jo lee@example.com, jo@example",
  ]);
  expect(read("Maya Chen\tmaya@example.com")).toEqual([
    "maya@example.com",
    "rest: Maya Chen",
  ]);
});

test("entering guests skips those invited, and puts back one taken off", () => {
  expect(
    enterGuests(
      { ...NO_GUEST_EDIT, add: ["new@example.com"], remove: [dana.email] },
      "Priya@example.com, new@example.com, dana@example.com, sam@example.com",
      [organizer, me, dana]
    )
  ).toEqual({
    add: ["new@example.com", "sam@example.com"],
    remove: [],
    text: "",
  });
});
