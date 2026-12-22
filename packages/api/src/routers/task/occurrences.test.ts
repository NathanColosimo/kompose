import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { expandTaskSeries, taskDates } from "./occurrences";
import { searchSnapshot } from "./search";
import { taskReference } from "./task-reference";

const date = (value: string) => Temporal.PlainDate.from(value);

test("a later window includes occurrence 53 and the inclusive end date", () => {
  expect(
    taskDates(
      {
        startDate: date("2027-01-01"),
        recurrence: { freq: "DAILY", interval: 1, until: "2027-02-23" },
      },
      { from: date("2027-02-22"), to: date("2027-03-01") }
    ).map(String)
  ).toEqual(["2027-02-22", "2027-02-23"]);
});

test("count starts in the first week even when viewing a later week", () => {
  expect(
    taskDates(
      {
        startDate: date("2027-01-06"),
        recurrence: {
          freq: "WEEKLY",
          interval: 2,
          byDay: ["FR", "MO"],
          count: 3,
        },
      },
      { from: date("2027-01-11"), to: date("2027-02-01") }
    ).map(String)
  ).toEqual(["2027-01-18", "2027-01-22"]);
});

test("the requested day returns after a shorter month or year", () => {
  expect(
    taskDates(
      {
        startDate: date("2027-01-31"),
        recurrence: { freq: "MONTHLY", byMonthDay: 31, interval: 1 },
      },
      { from: date("2027-01-31"), to: date("2027-04-30") }
    ).map(String)
  ).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
  expect(
    taskDates(
      {
        startDate: date("2024-02-29"),
        recurrence: { freq: "YEARLY", interval: 1 },
      },
      { from: date("2027-01-01"), to: date("2029-01-01") }
    ).map(String)
  ).toEqual(["2027-02-28", "2028-02-29"]);
});

const template = {
  id: "0193569a-5316-75d5-8220-dc489524d35c",
  userId: "owner",
  title: "Exercise",
  startDate: date("2027-01-30"),
  startTime: Temporal.PlainTime.from("09:00"),
  durationMinutes: 30,
  dueDate: date("2027-01-31"),
  status: "todo",
  description: null,
  links: [],
  tags: [],
  completedAt: null,
  createdAt: Temporal.Instant.from("2027-01-01T00:00Z"),
  updatedAt: Temporal.Instant.from("2027-01-01T00:00Z"),
  recurrence: { freq: "DAILY", interval: 1, count: 5 },
  seriesId: null,
} satisfies import("./contract").TaskSelectDecoded;

const february = {
  from: date("2027-02-01"),
  to: date("2027-03-01"),
  timeZone: "America/New_York",
};

test("a move keeps its original key, suppresses the old date and can share a day", () => {
  const moved = {
    ...template,
    seriesId: template.id,
    id: `${template.id}@2027-01-30`,
    startDate: date("2027-02-03"),
    dueDate: null,
    title: "Moved",
  };
  const exceptions = [
    { originalDate: date("2027-01-30"), task: moved },
    { originalDate: date("2027-01-31"), task: null },
    { originalDate: date("2027-02-01"), task: null },
    {
      originalDate: date("2027-02-02"),
      task: {
        ...moved,
        id: `${template.id}@2027-02-02`,
        startDate: date("2027-03-01"),
      },
    },
  ];
  const tasks = expandTaskSeries({ template, exceptions }, february);
  expect(
    tasks.map((t) => [t.id, t.title, String(t.startDate), String(t.dueDate)])
  ).toEqual([
    [`${template.id}@2027-01-30`, "Moved", "2027-02-03", "null"],
    [`${template.id}@2027-02-03`, "Exercise", "2027-02-03", "2027-02-04"],
  ]);
});

test("references accept standalone IDs and real dates only", () => {
  expect(taskReference.parse(template.id)).toEqual({ id: template.id });
  const id = `${template.id}@2024-02-29`;
  expect(taskReference.encode(taskReference.parse(id))).toBe(id);
  expect(taskReference.safeParse(`${template.id}@2027-02-29`).success).toBe(
    false
  );
  expect(taskReference.safeParse(`${id}@2024-03-01`).success).toBe(false);
});

test("include work that is due, still running, or completed in the viewer's day", () => {
  const tasks = expandTaskSeries(
    {
      template: {
        ...template,
        startTime: Temporal.PlainTime.from("23:45"),
        dueDate: date("2027-02-01"),
      },
      exceptions: [
        {
          originalDate: date("2027-02-02"),
          task: {
            ...template,
            seriesId: template.id,
            id: `${template.id}@2027-02-02`,
            startDate: date("2027-03-01"),
            status: "done",
            completedAt: Temporal.Instant.from("2027-02-02T04:30Z"),
          },
        },
      ],
    },
    { ...february, to: date("2027-02-02") }
  );
  expect(tasks.map((task) => task.id.slice(-10))).toEqual([
    "2027-01-30",
    "2027-01-31",
    "2027-02-01",
    "2027-02-02",
  ]);
});

test("undated search uses today's all-day slot but retains the oldest scheduled miss", () => {
  const today = date("2027-02-01");
  const search = (startTime: Temporal.PlainTime | null) =>
    searchSnapshot(
      {
        standalone: [],
        series: [
          {
            template: { ...template, startTime, dueDate: null },
            exceptions: [],
          },
        ],
      },
      { query: "exercise", today }
    );
  expect(search(null)[0]?.startDate).toEqual(today);
  expect(search(template.startTime)[0]?.startDate).toEqual(template.startDate);
});

test("finished all-day series stay searchable unless a date filter excludes them", () => {
  const snapshot = {
    standalone: [],
    series: [
      {
        template: { ...template, startTime: null, dueDate: null },
        exceptions: [{ originalDate: date("2027-02-03"), task: null }],
      },
    ],
  };
  const today = date("2027-03-01");
  expect(
    searchSnapshot(snapshot, { query: "exercise", today }).map((t) => t.id)
  ).toEqual([`${template.id}@2027-02-02`]);
  expect(searchSnapshot(snapshot, { startDateMin: today })).toEqual([]);
});
