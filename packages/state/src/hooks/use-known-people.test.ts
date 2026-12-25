import { expect, test } from "bun:test";
import { findPeople, knownPeople } from "./use-known-people";

const zoe = { displayName: "Zoë Marsh", email: "Zoe.M@example.com" };
const priya = { displayName: "Priya Shah", email: "ps@example.com" };

test("people are those met most often first, without the user, rooms and calendars, and found by the start of a word", () => {
  const known = knownPeople(
    [
      {
        attendees: [
          { email: priya.email },
          zoe,
          { email: "4b@resource.calendar.google.com", resource: true },
        ],
        organizer: { email: "abc@group.calendar.google.com" },
      },
      // On Sam's calendar, where the user is a guest like any other.
      {
        attendees: [
          { email: "me@example.com" },
          { email: "sam@example.com", self: true },
          zoe,
        ],
        organizer: priya,
      },
      { attendees: [zoe] },
    ],
    ["me@example.com"]
  );
  expect([...known]).toEqual([
    ["zoe.m@example.com", "Zoë Marsh"],
    ["ps@example.com", "Priya Shah"],
  ]);
  for (const typed of ["zoe", "mar", "Zoë m", "zoe.m@ex"]) {
    expect(findPeople(known, typed)).toEqual([
      ["zoe.m@example.com", "Zoë Marsh"],
    ]);
  }
  for (const typed of ["arsh", "example", "@", " "]) {
    expect(findPeople(known, typed)).toEqual([]);
  }
});
