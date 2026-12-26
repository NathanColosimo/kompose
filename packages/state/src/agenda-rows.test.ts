/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { agendaRows, dayRowKey } from "./agenda-rows";
import { googleEventsByDay, tasksByDay } from "./day-items";

const TIME_ZONE = "America/New_York";
const start = Temporal.PlainDate.from("2026-12-02");

function task(id: string, startDate: string, startTime: string) {
  return {
    blocks: [],
    durationMinutes: 30,
    id,
    startDate: Temporal.PlainDate.from(startDate),
    startTime: Temporal.PlainTime.from(startTime),
  } as unknown as Task;
}

function week(
  tasks: Task[],
  events: Parameters<typeof googleEventsByDay>[0] = [],
  today = start
) {
  const { allDay, timed } = googleEventsByDay(events, [], TIME_ZONE);
  return agendaRows({
    earlier: 0,
    items: {
      allDay,
      allDayTasks: tasksByDay(tasks, TIME_ZONE).allDay,
      tasks: tasksByDay(tasks, TIME_ZONE).timed,
      timed,
      workouts: new Map(),
    },
    later: 7,
    start,
    today,
  });
}

/** The rows as short text, such as "day 2026-12-02" and "task t1". */
function rows(...args: Parameters<typeof week>) {
  return week(...args).map((row) => {
    if (row.type === "day") {
      return `day ${row.day}${row.isEmpty ? " empty" : ""}`;
    }
    if (row.type === "gap") {
      return `gap ${row.day} to ${row.last}`;
    }
    if ("task" in row.item) {
      return `${row.type} ${row.item.task.id}`;
    }
    return row.type === "workout"
      ? `workout ${row.item.id}`
      : `${row.type} ${row.item.source.event.id}`;
  });
}

test("adding a later block today keeps the first agenda row's editor", () => {
  const draft = task("draft", start.toString(), "09:00");
  const blocks = ["09:00", "11:00"].map((time) => ({
    id: time,
    durationMinutes: 30,
    startDate: start,
    startTime: Temporal.PlainTime.from(time),
    done: false,
  }));
  const day = week([{ ...draft, blocks }]).filter((row) => row.type === "task");
  expect(day.map((row) => dayRowKey(row, day))).toEqual(["draft", "11:00"]);
});

test("ticking the first of two tasks at the same time keeps the top row in place", () => {
  const first = task("a", start.toString(), "08:00");
  const second = task("b", start.toString(), "08:00");
  const before = week([first, second]);
  const after = week([{ ...first, status: "done" }, second]);
  expect(after[1]).toEqual(
    expect.objectContaining({
      item: expect.objectContaining({ task: second }),
      key: before[1]?.key,
    })
  );
});

test("days with nothing on them are one gap, but for the first day", () => {
  expect(rows([task("t1", "2026-12-05", "09:00")])).toEqual([
    "day 2026-12-02 empty",
    "gap 2026-12-03 to 2026-12-04",
    "day 2026-12-05",
    "task t1",
    "gap 2026-12-06 to 2026-12-08",
  ]);
});

test("today has its heading inside a gap", () => {
  const today = Temporal.PlainDate.from("2026-12-04");
  expect(rows([], [], today)).toEqual([
    "day 2026-12-02 empty",
    "gap 2026-12-03 to 2026-12-03",
    "day 2026-12-04 empty",
    "gap 2026-12-05 to 2026-12-08",
  ]);
});

test("earlier days go above, and join the gap at the top as the same row", () => {
  const withTask = (earlier: number) =>
    agendaRows({
      earlier,
      items: {
        allDay: new Map(),
        allDayTasks: new Map(),
        tasks: tasksByDay([task("t1", "2026-11-20", "09:00")], TIME_ZONE).timed,
        timed: new Map(),
        workouts: new Map(),
      },
      later: 2,
      start,
      today: start,
    }).map((row) =>
      row.type === "gap" ? `${row.key} from ${row.day}` : row.key
    );
  expect(withTask(30)).toEqual([
    "gap-2026-11-19 from 2026-11-02",
    "2026-11-20",
    "2026-11-20:0",
    "gap-2026-12-01 from 2026-11-21",
    "2026-12-02",
    "gap-2026-12-03 from 2026-12-03",
  ]);
  expect(withTask(60)[0]).toBe("gap-2026-11-19 from 2026-10-03");
});

test("a day lists its all-day events, then the rest by start time", () => {
  const events = [
    {
      accountId: "a",
      calendarId: "c",
      event: {
        end: { dateTime: "2026-12-02T10:30:00-05:00" },
        id: "timed",
        start: { dateTime: "2026-12-02T10:00:00-05:00" },
      },
    },
    {
      accountId: "a",
      calendarId: "c",
      event: {
        end: { date: "2026-12-03" },
        id: "allDay",
        start: { date: "2026-12-02" },
      },
    },
  ];
  expect(
    rows(
      [
        task("late", "2026-12-02", "15:00"),
        task("early", "2026-12-02", "08:00"),
      ],
      events
    ).slice(0, 5)
  ).toEqual([
    "day 2026-12-02",
    "allDay allDay",
    "task early",
    "event timed",
    "task late",
  ]);
});
