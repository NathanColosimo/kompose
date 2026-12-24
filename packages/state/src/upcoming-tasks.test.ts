/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { upcomingDays } from "./upcoming-tasks";

const today = Temporal.PlainDate.from("2026-12-02");

const task = (
  title: string,
  start: string | null,
  rest: {
    due?: string;
    series?: string;
    status?: "done" | "todo";
    time?: string;
  } = {}
) => ({
  dueDate: rest.due ? Temporal.PlainDate.from(rest.due) : null,
  seriesMasterId: rest.series ?? null,
  startDate: start ? Temporal.PlainDate.from(start) : null,
  startTime: rest.time ? Temporal.PlainTime.from(rest.time) : null,
  status: rest.status ?? ("todo" as const),
  title,
});

const titles = (tasks: ReturnType<typeof task>[]) =>
  upcomingDays(tasks, today).map((day) => day.tasks.map((each) => each.title));

test("groups the tasks that start after today by day, soonest first", () => {
  const days = upcomingDays(
    [
      task("Dentist", "2026-12-09"),
      task("Meal prep", "2026-12-03"),
      task("Pack", "2026-12-09"),
    ],
    today
  );
  expect(days.map((day) => day.date.toString())).toEqual([
    "2026-12-03",
    "2026-12-09",
  ]);
  expect(days.map((day) => day.tasks.length)).toEqual([1, 2]);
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

test("lists a day's tasks with no time first, those due after those that start, then the rest by time", () => {
  expect(
    titles([
      task("Dinner", "2026-12-03", { time: "18:30" }),
      task("Book flights", null, { due: "2026-12-03" }),
      task("Run", "2026-12-03", { time: "07:00" }),
      task("Some time that day", "2026-12-03"),
    ])
  ).toEqual([["Some time that day", "Book flights", "Run", "Dinner"]]);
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

test("lists a repeat on each day of the next week, and after that only its next one", () => {
  const meditate = { series: "meditate" };
  const rent = { series: "rent" };
  expect(
    titles([
      task("Meditate Wed 2", "2026-12-02", meditate),
      task("Meditate Thu 3", "2026-12-03", { ...meditate, status: "done" }),
      task("Meditate Fri 4", "2026-12-04", meditate),
      task("Meditate Wed 9", "2026-12-09", meditate),
      task("Meditate Thu 10", "2026-12-10", meditate),
      task("Rent Jan", "2027-01-01", rent),
      task("Rent Feb", "2027-02-01", rent),
      task("Passport", "2027-02-01"),
      task("Visa", "2027-02-01"),
    ])
  ).toEqual([
    ["Meditate Fri 4"],
    ["Meditate Wed 9"],
    ["Rent Jan"],
    ["Passport", "Visa"],
  ]);
});
