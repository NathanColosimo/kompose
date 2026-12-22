import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { auditTaskSeries } from "./task-series-audit";

const now = Temporal.ZonedDateTime.from("2027-02-24T12:00[America/New_York]");
function row(day: number): Parameters<typeof auditTaskSeries>[0][number] {
  return {
    id: String(day),
    seriesMasterId: "1",
    userId: "owner",
    startDate: Temporal.PlainDate.from("2027-01-01").add({ days: day - 1 }),
    startTime: Temporal.PlainTime.from("09:00"),
    durationMinutes: 30,
    recurrence: day === 1 ? { freq: "DAILY", interval: 1, count: 3 } : null,
    dueDate: null,
    title: "private",
    links: [],
    description: null,
    isException: false,
    status: "todo",
    tags: [{ id: "tag" }],
  };
}

test("finds edits without relying on the exception flag and keeps task content out of the report", () => {
  const result = auditTaskSeries(
    [row(1), { ...row(2), tags: [] }, { ...row(3), status: "done" }],
    now
  );
  expect(result).toMatchObject([
    { seriesId: "1", review: [], snapshots: 2, completed: 1 },
  ]);
  expect(JSON.stringify(result)).not.toContain("private");
});

test("a gap does not imply a skip, and another user's master cannot fill in a missing rule", () => {
  const result = auditTaskSeries(
    [row(1), row(3), { ...row(2), userId: "other" }],
    now
  );
  expect(result.map((r) => r.review)).toEqual([
    ["missing dates"],
    ["missing dated master or rule"],
  ]);
});

test("reports only overdue work added beyond the safety cap", () => {
  const rows = Array.from({ length: 52 }, (_, i) => row(i + 1));
  const result = auditTaskSeries(
    [
      {
        ...row(1),
        recurrence: { freq: "DAILY", interval: 1, until: "2027-02-23" },
      },
      ...rows.slice(1),
    ],
    now
  );
  expect(result).toMatchObject([{ newlyOverdue: 2, review: [] }]);
});

test("leap-day drift requires review even when all stored dates match the old generator", () => {
  const rows = [
    "2024-02-29",
    "2025-02-28",
    "2026-02-28",
    "2027-02-28",
    "2028-02-28",
  ].map((startDate, i) => ({
    ...row(i + 1),
    startDate: Temporal.PlainDate.from(startDate),
  }));
  expect(
    auditTaskSeries(
      [
        {
          ...row(1),
          startDate: Temporal.PlainDate.from("2024-02-29"),
          recurrence: { freq: "YEARLY", interval: 1, count: 5 },
        },
        ...rows.slice(1),
      ],
      now
    )
  ).toMatchObject([{ review: ["leap-day shift"] }]);
});

test("a following edit with new defaults cannot silently revert on day 53", () => {
  const rows = Array.from({ length: 52 }, (_, i) => row(i + 1));
  const master = {
    ...row(1),
    recurrence: { freq: "DAILY", interval: 1 } as const,
  };
  const tail = rows.slice(2).map((task) => ({ ...task, title: "Run" }));
  const renamed = [master, row(2), ...tail];
  // A final individual edit can match the original defaults again.
  const mixed = [
    { ...row(52), isException: true },
    ...tail.slice(0, -1),
    master,
    row(2),
  ];
  const completed = (series: typeof rows) =>
    series.map((task) => ({
      ...task,
      status: "done" as const,
      isException: true,
    }));
  // Tag-only edits on the last date didn't set the flag at all.
  const retagged = rows.slice(2, -1).map((task) => ({ ...task, tags: [] }));
  for (const series of [
    renamed,
    completed(renamed),
    mixed,
    completed(mixed),
    [
      master,
      ...rows.slice(1, -1),
      ...completed([{ ...row(52), title: "Run" }]),
    ],
    [master, row(2), ...retagged, row(52)],
    [master, row(2), ...completed(retagged), row(52)],
  ]) {
    expect(auditTaskSeries(series, now)).toMatchObject([
      { review: ["uncertain defaults"] },
    ]);
  }
  const first = { ...master, status: "done" as const, isException: true };
  expect(auditTaskSeries([first, ...rows.slice(1)], now)).toMatchObject([
    { review: [], snapshots: 1 },
  ]);
  const single = { ...row(7), title: "Hike", isException: true };
  expect(
    auditTaskSeries([first, ...rows.slice(1, 6), single, ...rows.slice(7)], now)
  ).toMatchObject([{ review: [], snapshots: 2 }]);
});
