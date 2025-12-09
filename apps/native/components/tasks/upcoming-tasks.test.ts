/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { upcomingSections } from "./upcoming-tasks";

const today = Temporal.PlainDate.from("2026-12-02");

const task = (
  title: string,
  start: string | null,
  rest: { due?: string; status?: "done" | "todo"; time?: string } = {}
) => ({
  dueDate: rest.due ? Temporal.PlainDate.from(rest.due) : null,
  startDate: start ? Temporal.PlainDate.from(start) : null,
  startTime: rest.time ? Temporal.PlainTime.from(rest.time) : null,
  status: rest.status ?? ("todo" as const),
  title,
});

const titles = (tasks: ReturnType<typeof task>[]) =>
  upcomingSections(tasks, today).map((section) =>
    section.data.map((each) => each.title)
  );

test("groups the tasks that start after today by day, soonest first", () => {
  const sections = upcomingSections(
    [
      task("Dentist", "2026-12-09"),
      task("Meal prep", "2026-12-03"),
      task("Pack", "2026-12-09"),
    ],
    today
  );
  expect(sections.map((section) => section.data.length)).toEqual([1, 2]);
  expect(sections[0]?.title).toBe("Tomorrow");
  expect(sections[1]?.title).toContain("9");
});

test("leaves out today, the past, undated tasks, and done tasks", () => {
  expect(
    titles([
      task("Inbox", null),
      task("Today", "2026-12-02"),
      task("Late", "2026-11-30"),
      task("Due today", null, { due: "2026-12-02" }),
      task("Late deadline", null, { due: "2026-11-30" }),
      task("Done early", "2026-12-04", { status: "done" }),
      task("Kept", "2026-12-04"),
    ])
  ).toEqual([["Kept"]]);
});

test("lists a day's tasks with no time first, then the rest by time", () => {
  expect(
    titles([
      task("Dinner", "2026-12-03", { time: "18:30" }),
      task("Run", "2026-12-03", { time: "07:00" }),
      task("Some time that day", "2026-12-03"),
    ])
  ).toEqual([["Some time that day", "Run", "Dinner"]]);
});

test("lists a task with a due date and no start on its due day", () => {
  expect(
    titles([
      task("Book flights", null, { due: "2026-12-05" }),
      task("Pack", "2026-12-04"),
    ])
  ).toEqual([["Pack"], ["Book flights"]]);
});

test("lists a task with a start and a due date on its start only", () => {
  expect(
    titles([
      task("Draft goals", "2026-12-03", { due: "2026-12-09" }),
      task("Started today", "2026-12-02", { due: "2026-12-09" }),
    ])
  ).toEqual([["Draft goals"]]);
});

test("puts a day's deadlines after its tasks with no time, before the timed", () => {
  expect(
    titles([
      task("Dinner", "2026-12-03", { time: "18:30" }),
      task("Book flights", null, { due: "2026-12-03" }),
      task("Some time that day", "2026-12-03"),
    ])
  ).toEqual([["Some time that day", "Book flights", "Dinner"]]);
});
