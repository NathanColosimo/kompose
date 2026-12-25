import { expect, setSystemTime, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import { parsedTask } from "@kompose/task-parser/parser";
import { parseMarkup } from "@kompose/task-parser/spans";
import { Temporal } from "temporal-polyfill";
import { readNewSubtask, taskReadingAfterEdits } from "./task-reading";

test("a cleared date and tag return to the title, a replaced duration stays out", () => {
  const { spans, text } = parseMarkup(
    "[T:Call Sam] [S:tomorrow 3pm] [M:30m] [G:#work]"
  );
  const parsed = parsedTask(
    text,
    Temporal.Now.zonedDateTimeISO(),
    spans,
    [{ id: "work", name: "Work" }],
    [-9]
  );
  const read = taskReadingAfterEdits(parsed, {
    startDate: null,
    durationMinutes: 45,
    tagIds: [],
  });
  expect(read.title).toBe("Call Sam tomorrow 3pm #work");
  expect(read.startTime).toBeNull();
  expect(read.tags).toEqual([]);
});

const day = (date: string) => Temporal.PlainDate.from(date);
type Dates = Pick<Task, "dueDate" | "startDate">;

/** What a line typed on Tuesday, Dec 22 adds under a task with these dates. */
function newSubtask(markup: string, ...parentDates: Dates[]) {
  setSystemTime(new Date("2026-12-22T17:00:00Z"));
  const { spans, text } = parseMarkup(markup);
  const now = Temporal.Now.zonedDateTimeISO();
  const { startDate, startTime, title } = readNewSubtask({
    linkMeta: {},
    parentDates: parentDates.map((dates) => ({ ...dates, title: "" })),
    parsed: parsedTask(text, now, spans, [], [-9]),
    text,
    today: day("2026-12-22"),
  }).values;
  setSystemTime();
  return [title, startDate?.toString(), startTime?.toString()];
}

test("a new subtask is read inside its parent's dates", () => {
  const week = { dueDate: day("2026-12-31"), startDate: day("2026-12-28") };
  expect(newSubtask("[T:Book a van]", week)).toEqual([
    "Book a van",
    "2026-12-28",
    undefined,
  ]);
  expect(newSubtask("[T:Call Ann] [S:wednesday 3pm]", week)).toEqual([
    "Call Ann wednesday 3pm",
    "2026-12-28",
    undefined,
  ]);
  expect(newSubtask("[T:Call Ann] [S:dec 30 3pm]", week)).toEqual([
    "Call Ann",
    "2026-12-30",
    "15:00:00",
  ]);
  expect(newSubtask("[T:Call Ann] [S:at 3pm]", week)).toEqual([
    "Call Ann",
    "2026-12-28",
    "15:00:00",
  ]);
  expect(newSubtask("[T:Water the plants] [R:daily]", week)[0]).toBe(
    "Water the plants daily"
  );
});

test("a new subtask fits its parent's dates before and after a save", () => {
  const from = (date: string) => ({ dueDate: null, startDate: day(date) });
  // Moved to Monday, then moved back to today.
  expect(
    newSubtask("[T:Pack]", from("2026-12-22"), from("2026-12-28"))[1]
  ).toBe("2026-12-28");
  expect(
    newSubtask("[T:Pack]", from("2026-12-28"), from("2026-12-22"))[1]
  ).toBe("2026-12-28");
  // No day fits both.
  const past = { dueDate: day("2026-12-20"), startDate: day("2026-12-15") };
  expect(newSubtask("[T:Pack]", past, from("2026-12-28"))[1]).toBeUndefined();
});

test("a new subtask gets the tags its line names, not a guessed one", () => {
  const tagsOf = (markup: string) => {
    const { spans, text } = parseMarkup(markup);
    const now = Temporal.Now.zonedDateTimeISO();
    return readNewSubtask({
      linkMeta: {},
      parentDates: [],
      parsed: parsedTask(text, now, spans, [{ id: "e", name: "Errands" }], [9]),
      text,
      today: now.toPlainDate(),
    }).values.tagIds;
  };
  expect(tagsOf("[T:Buy travel insurance]")).toEqual([]);
  expect(tagsOf("[T:Buy travel insurance] [G:#errands]")).toEqual(["e"]);
  // Not its exact name: the words leave the title, so the reading has to stay.
  expect(tagsOf("[T:Buy travel insurance] [G:for errand]")).toEqual(["e"]);
});
