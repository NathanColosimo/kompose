/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import { nextEvent, startsIn } from "./next-event";

function timed(
  summary: string,
  start: string,
  end: string,
  rest?: Partial<GoogleEvent>
): { event: GoogleEvent } {
  return {
    event: {
      end: { dateTime: `2026-12-24T${end}:00-05:00` },
      id: summary,
      start: { dateTime: `2026-12-24T${start}:00-05:00` },
      summary,
      ...rest,
    },
  };
}

const events = [
  timed("Product sync", "13:00", "13:30"),
  timed("Standup", "09:30", "09:45"),
  timed("Declined", "09:26", "10:00", {
    attendees: [{ responseStatus: "declined", self: true }],
  }),
  timed("Christmas Eve", "00:00", "00:00", {
    end: { date: "2026-12-25" },
    start: { date: "2026-12-24" },
  }),
  timed("Tomorrow's gym", "07:00", "08:00", {
    end: { dateTime: "2026-12-25T08:00:00-05:00" },
    start: { dateTime: "2026-12-25T07:00:00-05:00" },
  }),
];

function at(time: string) {
  const next = nextEvent(
    events,
    Temporal.ZonedDateTime.from(`2026-12-24T${time}[America/New_York]`)
  );
  return next && [next.event.summary, startsIn(next.wait)];
}

test("shows today's next event, and one that began for ten minutes", () => {
  expect(at("09:24:10")).toEqual(["Standup", "in 6 min"]);
  expect(at("09:39:00")).toEqual(["Standup", "now"]);
  expect(at("09:40:00")).toEqual(["Product sync", "in 3h 20m"]);
  expect(at("13:30:00")).toBeUndefined();
});

test("moves on to an event that starts sooner than the last one began", () => {
  const backToBack = [
    timed("First", "09:00", "09:30"),
    timed("Second", "09:09", "09:30"),
  ];
  const now = Temporal.ZonedDateTime.from(
    "2026-12-24T09:04:50[America/New_York]"
  );
  expect(nextEvent(backToBack, now)?.event.summary).toBe("Second");
});
