/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { googleEventsByDay, tasksByDay } from "./day-items";
import type { MonthStrip } from "./month-grid";
import {
  jumpedMonthStrip,
  monthDate,
  monthGridWeeks,
  monthStripSlots,
  weekBars,
} from "./month-grid";

const TIME_ZONE = "America/New_York";
const SUNDAY = 7;
const month = (text: string) => Temporal.PlainYearMonth.from(text);

test("a month's page is six whole weeks from the week of the 1st", () => {
  // December 2026 starts on a Tuesday.
  const weeks = monthGridWeeks(month("2026-12"), SUNDAY);
  expect(weeks.map((week) => week.length)).toEqual([7, 7, 7, 7, 7, 7]);
  expect(weeks[0]?.[0]?.toString()).toBe("2026-11-29");
  expect(weeks[5]?.[6]?.toString()).toBe("2027-01-09");
});

test("a month that starts on the week's first day starts its page", () => {
  // February 2026 starts on a Sunday; with Monday weeks it starts a row late.
  expect(monthGridWeeks(month("2026-02"), SUNDAY)[0]?.[0]?.toString()).toBe(
    "2026-02-01"
  );
  expect(monthGridWeeks(month("2026-02"), 1)[0]?.[0]?.toString()).toBe(
    "2026-01-26"
  );
});

/** Every day of a month's page, in order, as YYYY-MM-DD. */
const pageDays = (text: string, weekStart: number) =>
  monthGridWeeks(month(text), weekStart)
    .flat()
    .map((day) => day.toString());

test("every row of a page starts on the week's first day", () => {
  for (const weekStart of [SUNDAY, 1]) {
    for (const week of monthGridWeeks(month("2026-12"), weekStart)) {
      expect(week[0]?.dayOfWeek).toBe(weekStart);
    }
  }
});

test("a page holds every day of its month, whatever the month's length", () => {
  // 28 days from a Sunday, 29 in a leap year, 30, and 31 from a Saturday.
  for (const text of ["2026-02", "2028-02", "2026-11", "2026-08"]) {
    const days = pageDays(text, SUNDAY);
    const inMonth = days.filter((day) => day.startsWith(text));
    expect(inMonth.length).toBe(month(text).daysInMonth);
    expect(inMonth[0]).toBe(`${text}-01`);
  }
});

test("a month of six weeks ends in the page's last row", () => {
  // August 2026 starts on a Saturday: the 30th and 31st are a sixth week.
  const weeks = monthGridWeeks(month("2026-08"), SUNDAY);
  expect(weeks[5]?.slice(0, 2).map((day) => day.toString())).toEqual([
    "2026-08-30",
    "2026-08-31",
  ]);
});

test("a page runs on into the next year, and back into the last", () => {
  expect(pageDays("2026-12", SUNDAY).at(-1)).toBe("2027-01-09");
  // January 2027 starts on a Friday.
  expect(pageDays("2027-01", SUNDAY)[0]).toBe("2026-12-27");
});

test("the days a clock change falls on are each on the page once", () => {
  // In New York the clocks go forward on March 8 and back on November 1,
  // 2026: days of 23 and 25 hours. A page counts days, not hours.
  for (const text of ["2026-03", "2026-11"]) {
    const days = pageDays(text, SUNDAY);
    expect(new Set(days).size).toBe(42);
    days.forEach((day, index) => {
      const next = days[index + 1];
      if (next) {
        expect(Temporal.PlainDate.from(day).until(next).days).toBe(1);
      }
    });
  }
  expect(pageDays("2026-03", SUNDAY).slice(7, 9)).toEqual([
    "2026-03-08",
    "2026-03-09",
  ]);
  expect(pageDays("2026-11", SUNDAY).slice(0, 2)).toEqual([
    "2026-11-01",
    "2026-11-02",
  ]);
});

test("paging to a month lands on today in this month and on the 1st in another", () => {
  const today = Temporal.PlainDate.from("2026-12-02");
  expect(monthDate(month("2026-12"), today).toString()).toBe("2026-12-02");
  expect(monthDate(month("2027-01"), today).toString()).toBe("2027-01-01");
});

/** The months drawn, in order. */
function drawn(strip: MonthStrip, settled: MonthStrip | null) {
  return monthStripSlots(strip, settled).map((slot) =>
    strip.origin.add({ months: slot }).toString()
  );
}

const resting: MonthStrip = {
  center: month("2026-12"),
  month: month("2026-12"),
  origin: month("2026-12"),
};

test("the first draw is the month in view; two each side follow", () => {
  expect(drawn(resting, null)).toEqual(["2026-12"]);
  expect(drawn(resting, resting)).toEqual([
    "2026-10",
    "2026-11",
    "2026-12",
    "2027-01",
    "2027-02",
  ]);
});

test("turning a month draws nothing new until the strip comes to rest", () => {
  const turning = { ...resting, month: month("2027-01") };
  expect(drawn(turning, resting)).toEqual(drawn(resting, resting));

  // A second swipe before it rests reaches the edge of what is drawn.
  const again = { ...turning, center: turning.month, month: month("2027-02") };
  expect(drawn(again, resting)).toEqual(drawn(resting, resting));
});

test("a jump shows the new month in the slot the old one had", () => {
  const paged = {
    ...resting,
    center: month("2027-02"),
    month: month("2027-02"),
  };
  const jumped = jumpedMonthStrip(paged, month("2026-12"));
  expect(jumped.origin.toString()).toBe("2026-10");
  // The months around the old one stay drawn until the new one's are.
  expect(drawn(jumped, paged)).toEqual([
    "2026-12",
    "2027-01",
    "2027-02",
    "2027-03",
    "2027-04",
  ]);
});

function task(id: string, start: string, durationMinutes = 30) {
  const [startDate, startTime] = start.split("T");
  return {
    durationMinutes,
    id,
    startDate: Temporal.PlainDate.from(startDate ?? ""),
    startTime: Temporal.PlainTime.from(startTime ?? ""),
    status: "todo",
    tags: [],
  } as unknown as TaskSelectDecoded;
}

/** An all-day event from `start` to `end`, its last day. */
function allDay(id: string, start: string, end = start) {
  return {
    accountId: "a",
    calendarId: "c",
    event: {
      end: { date: Temporal.PlainDate.from(end).add({ days: 1 }).toString() },
      id,
      start: { date: start },
    },
  };
}

/** The week of December 2026 from `weekOf`, and what its row shows. */
function weekShown(
  weekOf: string,
  lines: number,
  events: ReturnType<typeof allDay>[],
  tasks: TaskSelectDecoded[] = []
) {
  const first = Temporal.PlainDate.from(weekOf);
  const week = Array.from({ length: 7 }, (_, day) => first.add({ days: day }));
  const shown = weekBars(
    week,
    {
      ...googleEventsByDay(
        events as Parameters<typeof googleEventsByDay>[0],
        [],
        TIME_ZONE
      ),
      allDayTasks: tasksByDay(tasks, TIME_ZONE).allDay,
      tasks: tasksByDay(tasks, TIME_ZONE).timed,
      workouts: new Map(),
    },
    lines,
    3,
    month("2026-12")
  );
  return { shown, week };
}

/**
 * What a week's row of December 2026 shows: each bar as its id, the
 * weekdays it covers and its line, with "<" or ">" where the item runs on
 * past the bar, and each day's "+N".
 */
function row(...of: Parameters<typeof weekShown>) {
  const { shown, week } = weekShown(...of);
  const weekday = (column: number) =>
    week[column]?.toLocaleString("en-US", { weekday: "short" });
  return [
    ...shown.bars.map((bar) => {
      const id =
        "task" in bar.bar.item
          ? bar.bar.item.task.id
          : bar.bar.item.source.event.id;
      const last = bar.column + bar.days - 1;
      const days =
        bar.days === 1
          ? weekday(bar.column)
          : `${weekday(bar.column)}-${weekday(last)}`;
      return `${bar.continuesBefore ? "<" : ""}${id} ${days} line ${bar.line}${bar.continuesAfter ? ">" : ""}${bar.isOutside ? " dimmed" : ""}`;
    }),
    ...shown.days.flatMap((day, column) =>
      day.more ? [`+${day.more} ${weekday(column)} line ${day.moreLine}`] : []
    ),
  ];
}

const morning = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    task(`t${index + 1}`, `2026-12-09T${String(9 + index).padStart(2, "0")}:00`)
  );

test("an event of several days is one bar across them, and the day's others line up under it", () => {
  expect(
    row(
      "2026-12-06",
      4,
      [allDay("trip", "2026-12-08", "2026-12-10")],
      morning(2)
    )
  ).toEqual(["trip Tue-Thu line 0", "t1 Wed line 1", "t2 Wed line 2"]);
});

test("a bar keeps its line on every day, so a later day's bar goes over it where there is room", () => {
  expect(
    row("2026-12-06", 4, [
      allDay("trip", "2026-12-07", "2026-12-08"),
      allDay("visit", "2026-12-08", "2026-12-10"),
      allDay("fair", "2026-12-10"),
    ])
  ).toEqual(["trip Mon-Tue line 0", "visit Tue-Thu line 1", "fair Thu line 0"]);
});

test("a bar that runs past the week's end goes on at the start of the next row", () => {
  const events = [allDay("trip", "2026-12-11", "2026-12-14")];
  expect(row("2026-12-06", 4, events)).toEqual(["trip Fri-Sat line 0>"]);
  expect(row("2026-12-13", 4, events)).toEqual(["<trip Sun-Mon line 0"]);
});

test("a task that runs past midnight is one bar over both days", () => {
  expect(
    row("2026-12-06", 4, [], [task("late", "2026-12-08T23:00", 120)])
  ).toEqual(["late Tue-Wed line 0"]);
});

test("a bar is cut where the month ends, and its part outside is dimmed", () => {
  expect(
    row("2026-11-29", 4, [allDay("trip", "2026-11-30", "2026-12-01")])
  ).toEqual(["trip Mon line 0> dimmed", "<trip Tue line 0"]);
});

test("more than three become three bars and a count of the rest", () => {
  expect(
    row(
      "2026-12-06",
      4,
      [allDay("trip", "2026-12-08", "2026-12-09")],
      morning(4)
    )
  ).toEqual([
    "trip Tue-Wed line 0",
    "t1 Wed line 1",
    "t2 Wed line 2",
    "+2 Wed line 3",
  ]);
});

test("a short cell gives its last line to the count, on that day only", () => {
  const trip = [allDay("trip", "2026-12-08", "2026-12-09")];
  expect(row("2026-12-06", 3, trip, morning(2))).toEqual([
    "trip Tue-Wed line 0",
    "t1 Wed line 1",
    "t2 Wed line 2",
  ]);
  expect(row("2026-12-06", 3, trip, morning(4))).toEqual([
    "trip Tue-Wed line 0",
    "t1 Wed line 1",
    "+3 Wed line 2",
  ]);
  // A bar on the count's line shows on its other days.
  expect(
    row(
      "2026-12-06",
      3,
      [
        allDay("trip", "2026-12-07", "2026-12-09"),
        allDay("visit", "2026-12-07", "2026-12-09"),
        allDay("fair", "2026-12-08", "2026-12-09"),
      ],
      morning(2)
    )
  ).toEqual([
    "trip Mon-Wed line 0",
    "visit Mon-Wed line 1",
    "fair Tue line 2>",
    "+3 Wed line 2",
  ]);
  expect(row("2026-12-06", 1, [], morning(2))).toEqual(["+2 Wed line 0"]);
});

test("a day's dots are its first three items, the all-day ones first", () => {
  const { shown } = weekShown(
    "2026-12-06",
    3,
    [allDay("trip", "2026-12-08", "2026-12-09")],
    morning(3)
  );
  const dots = shown.days.map((day) =>
    day.dots.map((dot) =>
      "task" in dot.item ? dot.item.task.id : dot.item.source.event.id
    )
  );
  // Sunday to Saturday; the tasks are on Wednesday the 9th.
  expect(dots).toEqual([[], [], ["trip"], ["trip", "t1", "t2"], [], [], []]);
});
