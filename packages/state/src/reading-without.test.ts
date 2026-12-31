/// <reference types="bun" />

import { expect, test } from "bun:test";
import { parsedTask } from "@kompose/task-parser/parser";
import { parseMarkup } from "@kompose/task-parser/spans";
import { Temporal } from "temporal-polyfill";
import { readingWithout } from "./reading-without";
import { resolvedTitle, withReading } from "./task-reading";

// A Wednesday.
const now = Temporal.ZonedDateTime.from(
  "2026-12-02T14:07:00-05:00[America/New_York]"
);
const tags = [
  { id: "tag-health", name: "Health" },
  { id: "tag-work", name: "Work" },
];

/** A reading from marked-up text; the tag classifier picks no tag itself. */
function reading(marked: string) {
  const { spans, text } = parseMarkup(marked);
  return parsedTask(text, now, spans, tags, [-9, -9]);
}
const without = (marked: string, ...fields: string[]) => {
  const read = reading(marked);
  return readingWithout(read, new Set(fields), now);
};

const CALL_MOM = "[T:Call mom] [S:tomorrow 3pm] [M:30m] [G:#health]";

test("with nothing taken off, the reading is unchanged", () => {
  const read = reading(CALL_MOM);
  expect(readingWithout(read, new Set(), now)).toBe(read);
});

test("a start taken off leaves no day or time, and its words in the title", () => {
  const read = without(CALL_MOM, "start");
  expect(read.title).toBe("Call mom tomorrow 3pm");
  expect(read.startDate).toBeNull();
  expect(read.startTime).toBeNull();
  expect(read.durationMinutes).toBe(30);
  expect(read.tags.map((tag) => tag.id)).toEqual(["tag-health"]);
});

test("a start read from an end goes too", () => {
  const read = without("[T:Team lunch] until [U:2 tomorrow]", "start");
  expect(read.title).toBe("Team lunch until 2 tomorrow");
  expect(read.startDate).toBeNull();
  expect(read.durationMinutes).toBeNull();
});

test("a length taken off keeps the day and time", () => {
  const read = without(CALL_MOM, "duration");
  expect(read.title).toBe("Call mom 30m");
  expect(read.startDate?.toString()).toBe("2026-12-03");
  expect(read.startTime?.toString()).toBe("15:00:00");
  expect(read.durationMinutes).toBeNull();
});

test("a repeat goes with its start", () => {
  const read = without("[T:Water plants] [R:every monday]", "start");
  expect(read.title).toBe("Water plants every monday");
  expect(read.recurrence).toBeNull();
  expect(read.startDate).toBeNull();
});

test("a repeat taken off keeps its time", () => {
  const read = without("[T:Standup] [R:every weekday] [S:9am]", "repeat");
  expect(read.title).toBe("Standup every weekday");
  expect(read.recurrence).toBeNull();
  expect(read.startTime?.toString()).toBe("09:00:00");
});

test("a due date taken off keeps the start", () => {
  const read = without("[T:Taxes] [S:friday] by [U:dec 20]", "due");
  expect(read.dueDate).toBeNull();
  expect(read.startDate?.toString()).toBe("2026-12-04");
});

test("a tag taken off leaves the other tag, and its own word in the title", () => {
  const read = without("[T:Stretch] [G:#health] [G:#work]", "tag-health");
  expect(read.title).toBe("Stretch #health");
  expect(read.tags.map((tag) => tag.id)).toEqual(["tag-work"]);
});

test("the words before a part taken off go back with it, as typed", () => {
  const read = without(
    "[T:Lunch with Sam] [S:tomorrow 1pm] for [M:1h]",
    "start",
    "duration"
  );
  expect(read.title).toBe("Lunch with Sam tomorrow 1pm for 1h");
  expect(read.startDate).toBeNull();
  expect(read.durationMinutes).toBeNull();
});

test("a length taken off keeps its cue and the time before it", () => {
  const read = without("[T:Call mom] at [S:4pm] for [M:30m]", "duration");
  expect(read.title).toBe("Call mom for 30m");
  expect(read.startTime?.toString()).toBe("16:00:00");
});

test("a repeat taken off keeps a time read as part of it, on the repeat's day", () => {
  const read = without("[T:Standup] [R:every monday 9am] [M:15m]", "repeat");
  expect(read.title).toBe("Standup every monday");
  expect(read.recurrence).toBeNull();
  // On a Wednesday afternoon "9am" alone would be Thursday's.
  expect(read.startDate?.toString()).toBe("2026-12-07");
  expect(read.startTime?.toString()).toBe("09:00:00");
  expect(read.durationMinutes).toBe(15);
});

const slotTask = {
  checklist: [],
  description: "",
  dueDate: null,
  durationMinutes: 45,
  links: [],
  recurrence: null,
  startDate: now.toPlainDate(),
  startTime: now.toPlainTime(),
  tagIds: ["home"],
  title: "Call Sam tomorrow #work",
};

test("a reading adds tags to the initial tag and preserves the chosen slot time", () => {
  const read = reading("[T:Call Sam] [S:tomorrow] [G:#work]");
  const draft = withReading(slotTask, read, {});
  expect(draft.startDate?.toString()).toBe("2026-12-03");
  expect(draft.startTime).toEqual(now.toPlainTime());
  expect(draft.tagIds).toEqual(["home", "tag-work"]);
  expect(resolvedTitle(draft, read)).toBe("Call Sam");
});

test("a text read as only a tag is saved as typed", () => {
  const read = reading("[G:#work]");
  const draft = withReading({ ...slotTask, title: "#work " }, read, {});
  expect(draft.tagIds).toEqual(["home", "tag-work"]);
  expect(resolvedTitle(draft, read)).toBe("#work");
});

test("a link alone is named after its site when its page has no title", () => {
  const link = { fetchedAt: "", url: "https://example.com/menu" };
  const links = [{ ...link, provider: "unknown" as const, title: "" }];
  expect(resolvedTitle({ ...slotTask, links, title: "" }, null)).toBe(
    "example.com"
  );
});

test("on a given day, a time with no day of its own lands on it", () => {
  const day = Temporal.PlainDate.from("2026-12-07");
  const onDay = (marked: string) =>
    readingWithout(reading(marked), new Set(), now, day);
  const call = onDay("[T:Call teacher] [S:at 9am]");
  expect(call.startDate?.toString()).toBe("2026-12-07");
  expect(call.startTime?.toString()).toBe("09:00:00");
  const dated = onDay("[T:Bibliography] [S:dec 19 3pm]");
  expect(dated.startDate?.toString()).toBe("2026-12-19");
  const daily = reading("[T:Water plants] [R:daily at 8am]");
  const today = readingWithout(daily, new Set(), now, now.toPlainDate());
  expect(today.startDate).toEqual(daily.startDate);
});
