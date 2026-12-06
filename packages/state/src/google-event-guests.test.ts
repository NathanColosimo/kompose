import { expect, test } from "bun:test";
import {
  eventPeople,
  eventReply,
  guestsChanged,
  isInvitation,
  newGuestEmail,
  withEventReply,
} from "./google-event-guests";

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

test("an answer changes only the user's own entry", () => {
  expect(
    withEventReply({ attendees: [organizer, me, dana], id: "e" }, "declined")
  ).toEqual({
    attendees: [organizer, { ...me, responseStatus: "declined" }, dana],
    id: "e",
  });
});

test("an invitation is someone else's event the user is a guest of", () => {
  const theirs = { email: organizer.email, self: false };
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

test("only a whole address that isn't invited yet can be added", () => {
  const typed = (text: string) => newGuestEmail(text, [organizer, dana]);
  expect(typed("  Jordan.Lee@Example.com ")).toBe("jordan.lee@example.com");
  for (const text of [
    "",
    "jordan",
    "jordan@",
    "jordan@example",
    "jordan@example.",
    "jordan@.com",
    "jordan lee@example.com",
    "jordan@@example.com",
    // Invited already, however it's capitalised.
    "Dana@example.com",
  ]) {
    expect(typed(text)).toBeNull();
  }
});

test("guests change when someone is added or removed, not when one answers", () => {
  expect(guestsChanged([organizer, dana], [dana, organizer])).toBe(false);
  expect(
    guestsChanged(
      [organizer, dana],
      [organizer, { ...dana, responseStatus: "declined" }]
    )
  ).toBe(false);
  expect(guestsChanged(undefined, [])).toBe(false);
  expect(guestsChanged([organizer, dana], [organizer])).toBe(true);
  expect(guestsChanged(undefined, [dana])).toBe(true);
});
