/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { newTaskParamsFromLink } from "./new-task-link";

// 2:07 in the afternoon in New York.
const now = Temporal.ZonedDateTime.from(
  "2026-12-02T14:07:30-05:00[America/New_York]"
);
const tagIds = ["tag-health", "tag-work"];
const params = (link: Parameters<typeof newTaskParamsFromLink>[0]) =>
  newTaskParamsFromLink(link, now, tagIds);

test("an inbox link asks for a task with no date, whatever else it carries", () => {
  expect(params({ compose: "inbox" })).toEqual({});
  expect(
    params({
      compose: "inbox",
      start: "2026-12-02T21:00:00Z",
      tag: "tag-health",
    })
  ).toEqual({});
});

test("a task link asks for a task today", () => {
  expect(params({ compose: "task" })).toEqual({ startDate: "2026-12-02" });
});

test("a start still to come is kept, in the phone's time zone", () => {
  expect(params({ compose: "task", start: "2026-12-02T21:00:00Z" })).toEqual({
    startDate: "2026-12-02",
    startTime: "16:00",
  });
  expect(params({ compose: "task", start: "2026-12-03T14:30:00Z" })).toEqual({
    startDate: "2026-12-03",
    startTime: "09:30",
  });
});

test("a start that has passed becomes the next quarter hour", () => {
  expect(params({ compose: "task", start: "2026-12-02T18:00:00Z" })).toEqual({
    startDate: "2026-12-02",
    startTime: "14:15",
  });
  const lateEvening = Temporal.ZonedDateTime.from(
    "2026-12-02T23:50:00-05:00[America/New_York]"
  );
  expect(
    newTaskParamsFromLink(
      { compose: "task", start: "2026-12-02T18:00:00Z" },
      lateEvening,
      tagIds
    )
  ).toEqual({ startDate: "2026-12-03", startTime: "00:00" });
});

test("a start that isn't a moment is left out", () => {
  expect(params({ compose: "task", start: "soon" })).toEqual({
    startDate: "2026-12-02",
  });
});

test("a tag is kept only when it is one of the user's", () => {
  expect(params({ compose: "task", tag: "tag-work" })).toEqual({
    startDate: "2026-12-02",
    tagId: "tag-work",
  });
  expect(params({ compose: "task", tag: "someone-elses" })).toEqual({
    startDate: "2026-12-02",
  });
});

test("a link that asks for no new task gives none", () => {
  expect(params({})).toBeNull();
  expect(params({ compose: "event" })).toBeNull();
});
