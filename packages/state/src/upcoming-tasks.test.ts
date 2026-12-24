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
    parent?: string;
    status?: "done" | "todo";
    time?: string;
  } = {}
) => ({
  createdAt: Temporal.Instant.from("2026-12-01T12:00:00Z"),
  dueDate: rest.due ? Temporal.PlainDate.from(rest.due) : null,
  id: title,
  parentTaskId: rest.parent ?? null,
  startDate: start ? Temporal.PlainDate.from(start) : null,
  startTime: rest.time ? Temporal.PlainTime.from(rest.time) : null,
  status: rest.status ?? ("todo" as const),
  subtaskPosition: 0,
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

test("lists a day's subtasks under their parent, done or not, and those with a time by time", () => {
  expect(
    titles([
      task("Light candles", "2026-12-04", { parent: "Party" }),
      task("Pack the car", "2026-12-04", { parent: "Trip", time: "18:30" }),
      task("Buy firewood", null, { due: "2026-12-04", parent: "Trip" }),
      task("Water plants", "2026-12-04"),
      task("Trip", "2026-12-04"),
      task("Party", "2026-12-04", { status: "done" }),
      task("Pay rent", "2026-12-04"),
      task("Lunch", "2026-12-04", { time: "12:00" }),
      task("Buy wine", "2026-12-04", { parent: "Dinner" }),
      task("Draw the flow", "2026-12-04", { parent: "Slides" }),
      task("Dinner", "2026-12-04", { status: "done", time: "18:00" }),
      task("Slides", "2026-12-04", { time: "09:45" }),
    ])
  ).toEqual([
    [
      "Water plants",
      "Trip",
      "Buy firewood",
      "Light candles",
      "Pay rent",
      "Slides",
      "Draw the flow",
      "Lunch",
      "Buy wine",
      "Pack the car",
    ],
  ]);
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
