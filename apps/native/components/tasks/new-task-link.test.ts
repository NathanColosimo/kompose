/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { newTaskForList, newTaskFromLink } from "./new-task-link";

const now = Temporal.ZonedDateTime.from(
  "2026-12-02T14:07:30-05:00[America/New_York]"
);
const tagIds = ["tag-health", "tag-work"];

/** What a link gives, with its dates and times as text. */
function linked(
  link: Parameters<typeof newTaskFromLink>[0],
  at: Temporal.ZonedDateTime = now
) {
  const task = newTaskFromLink(link, at, tagIds);
  return (
    task && {
      start: [task.given.startDate, task.given.startTime]
        .filter(Boolean)
        .join(" "),
      tagIds: task.given.tagIds,
      text: task.text,
    }
  );
}

test("an inbox link asks for a task with no date, whatever else it carries", () => {
  const nothing = { start: "", tagIds: [], text: "" };
  expect(linked({ compose: "inbox" })).toEqual(nothing);
  expect(
    linked({
      compose: "inbox",
      start: "2026-12-02T21:00:00Z",
      tag: "tag-health",
    })
  ).toEqual(nothing);
});

test("a task link asks for a task today", () => {
  expect(linked({ compose: "task" })?.start).toBe("2026-12-02");
});

test("a start still to come is kept, in the phone's time zone", () => {
  expect(
    linked({ compose: "task", start: "2026-12-02T21:00:00Z" })?.start
  ).toBe("2026-12-02 16:00:00");
  expect(
    linked({ compose: "task", start: "2026-12-03T14:30:00Z" })?.start
  ).toBe("2026-12-03 09:30:00");
});

test("a start that has passed becomes the next quarter hour", () => {
  const passed = { compose: "task", start: "2026-12-02T18:00:00Z" };
  expect(linked(passed)?.start).toBe("2026-12-02 14:15:00");
  const lateEvening = Temporal.ZonedDateTime.from(
    "2026-12-02T23:50:00-05:00[America/New_York]"
  );
  expect(linked(passed, lateEvening)?.start).toBe("2026-12-03 00:00:00");
});

test("a start that isn't a moment is left out", () => {
  expect(linked({ compose: "task", start: "soon" })?.start).toBe("2026-12-02");
});

test("a tag is kept only when it is one of the user's", () => {
  expect(linked({ compose: "task", tag: "tag-work" })?.tagIds).toEqual([
    "tag-work",
  ]);
  expect(linked({ compose: "task", tag: "someone-elses" })?.tagIds).toEqual([]);
});

test("any other compose is the text to start from, with no date", () => {
  expect(linked({ compose: "Call mom tomorrow 3pm" })).toEqual({
    start: "",
    tagIds: [],
    text: "Call mom tomorrow 3pm",
  });
});

test("a link that asks for no new task gives none", () => {
  expect(linked({})).toBeNull();
  expect(linked({ start: "2026-12-02T21:00:00Z" })).toBeNull();
});

test("a task added from a list belongs to it", () => {
  const today = now.toPlainDate();
  const start = (list: string) =>
    newTaskForList(list, today).startDate?.toString();
  expect(newTaskForList("inbox", today)).toEqual({
    startDate: null,
    startTime: null,
    tagIds: [],
  });
  expect(start("today")).toBe("2026-12-02");
  expect(start("upcoming")).toBe("2026-12-03");
  expect(start("tag-work")).toBeUndefined();
  expect(newTaskForList("tag-work", today).tagIds).toEqual(["tag-work"]);
});
