import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { addedNotice } from "./added-notice";

const today = Temporal.PlainDate.from("2026-12-06");
const day = (date: string | null, time: string | null = null) => ({
  recurrence: null,
  startDate: date ? Temporal.PlainDate.from(date) : null,
  startTime: time ? Temporal.PlainTime.from(time) : null,
  tagIds: ["errands"],
});

test("says nothing about a task that is in the list on screen", () => {
  expect(addedNotice(day(null), "inbox", today)).toBeNull();
  expect(addedNotice(day("2026-12-06"), "today", today)).toBeNull();
  expect(addedNotice(day("2026-12-07", "13:00"), "upcoming", today)).toBeNull();
  // A tag's list has the task whatever its day.
  expect(addedNotice(day("2026-12-07"), "errands", today)).toBeNull();
});

test("names the list a task went to, and when it starts", () => {
  expect(addedNotice(day("2026-12-07", "13:00"), "inbox", today)).toEqual({
    label: "Upcoming · Tomorrow 1:00 PM",
    list: "upcoming",
  });
  expect(addedNotice(day("2026-12-11"), "today", today)).toEqual({
    label: "Upcoming · Fri, Dec 11",
    list: "upcoming",
  });
  expect(addedNotice(day("2026-12-06", "16:30"), "inbox", today)).toEqual({
    label: "Today · 4:30 PM",
    list: "today",
  });
  expect(addedNotice(day("2026-12-06"), "upcoming", today)).toEqual({
    label: "Today",
    list: "today",
  });
});

test("a task with no day went to Inbox, from a dated list or another tag's", () => {
  const inbox = { label: "Inbox", list: "inbox" } as const;
  expect(addedNotice(day(null), "today", today)).toEqual(inbox);
  expect(addedNotice(day(null), "upcoming", today)).toEqual(inbox);
  expect(addedNotice(day(null), "health", today)).toEqual(inbox);
});
