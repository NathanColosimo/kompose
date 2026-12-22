import { isDeepStrictEqual } from "node:util";
import type { TaskSelect } from "@kompose/db/schema/task";
import type { Temporal } from "temporal-polyfill";
import { datedRecurrenceSchema } from "../routers/task/contract";
import { taskDates, taskRule } from "../routers/task/occurrences";
import { isPastDue } from "../routers/task/presentation";
import { generateOccurrences } from "./legacy-recurrence";

// The audit must also run on a snapshot taken before the storage migration.
export const auditColumns = {
  id: true,
  userId: true,
  seriesMasterId: true,
  isException: true,
  recurrence: true,
  status: true,
  title: true,
  description: true,
  links: true,
  durationMinutes: true,
  startDate: true,
  startTime: true,
  dueDate: true,
} as const;
type Row = Pick<TaskSelect, keyof typeof auditColumns> & {
  tags: { id: string }[];
};

function defaults(row: Row) {
  const {
    title,
    description,
    links,
    durationMinutes,
    startTime,
    startDate,
    dueDate,
  } = row;
  return {
    title,
    description,
    links,
    durationMinutes,
    startTime: startTime?.toString(),
    dueOffset: startDate && dueDate ? startDate.until(dueDate).days : null,
    tags: row.tags.map((tag) => tag.id).sort(),
  };
}

export function sameDefaults(a: Row, b: Row) {
  return isDeepStrictEqual(defaults(a), defaults(b));
}

export function needsSnapshot(master: Row, row: Row) {
  return row.isException || row.status !== "todo" || !sameDefaults(row, master);
}

// An earlier individual edit is safe to carry when a later ordinary
// slot confirms the defaults. Completion also set the exception flag,
// while tag-only edits never did, so neither can prove a continuation.
function uncertainContinuation(master: Row, rows: Row[]) {
  const base = defaults(master);
  const lastRegular = rows
    .filter((row) => !row.isException && row.startDate)
    .map((row) => String(row.startDate))
    .sort()
    .at(-1);
  return rows.some((row) => {
    const fields = defaults(row);
    if (isDeepStrictEqual(fields, base)) {
      return false;
    }
    return (
      !(row.isException && lastRegular) ||
      String(row.startDate) > lastRegular ||
      !isDeepStrictEqual(fields.tags, base.tags)
    );
  });
}

function inspectSeries(
  seriesId: string,
  rows: Row[],
  now: Temporal.ZonedDateTime
) {
  const master = rows.find(
    (r) => r.id === seriesId && r.seriesMasterId === seriesId
  );
  const review: string[] = [];
  const report = {
    seriesId,
    rows: rows.length,
    completed: rows.filter((r) => r.status === "done").length,
    review,
  };
  if (!(master?.startDate && master.recurrence)) {
    review.push("missing dated master or rule");
    return report;
  }
  const parsed = datedRecurrenceSchema.safeParse(master.recurrence);
  if (!parsed.success) {
    review.push("invalid rule");
    return report;
  }
  const recurrence = parsed.data;
  const startDate = master.startDate;
  const legacy = generateOccurrences(recurrence, startDate);
  const last = legacy.at(-1);
  if (!last) {
    review.push("empty rule");
    return report;
  }
  review.push(...checkSlots(rows, master, legacy));
  const schedule = { recurrence, startDate };
  const after = last.add({ days: 1 });
  // Leap years can move the last date just outside the old horizon.
  const proposed = taskDates(schedule, { from: startDate, to: after });
  if (!isDeepStrictEqual(proposed.map(String), legacy.map(String))) {
    review.push(
      startDate.month === 2 &&
        startDate.day === 29 &&
        recurrence.freq === "YEARLY"
        ? "leap-day shift"
        : "changed schedule"
    );
  }
  const base = defaults(master);
  const corroborated = rows.some(
    (row) => row !== master && sameDefaults(row, master)
  );
  if (
    (rows.length > 1 && !corroborated) ||
    (taskRule(schedule).next(last.toZonedDateTime("UTC")) &&
      uncertainContinuation(master, rows))
  ) {
    review.push("uncertain defaults");
  }
  // Completing just the first occurrence set the old exception flag too.
  if (master.isException && !(master.status !== "todo" && corroborated)) {
    review.push("edited first occurrence");
  }
  const snapshots = rows.filter((row) => needsSnapshot(master, row)).length;
  const newlyOverdue =
    recurrence.count === undefined
      ? countOverdueAfterCap(
          master,
          taskDates(schedule, {
            from: after,
            to: now
              .toPlainDate()
              .add({ days: 1 - Math.min(0, base.dueOffset ?? 0) }),
          }),
          now
        )
      : 0;
  return { ...report, snapshots, newlyOverdue };
}

function checkSlots(rows: Row[], master: Row, legacy: Temporal.PlainDate[]) {
  const review: string[] = [];
  const dates = new Set(legacy.map(String));
  const actual = new Set(rows.map((row) => row.startDate?.toString()));
  if (rows.some((row) => row !== master && row.recurrence)) {
    review.push("multiple rules");
  }
  if (actual.size !== rows.length || dates.size !== legacy.length) {
    review.push("duplicate dates");
  }
  if (
    rows.some((row) => !(row.startDate && dates.has(row.startDate.toString())))
  ) {
    review.push("unmatched dates");
  }
  if (legacy.some((date) => !actual.has(date.toString()))) {
    review.push("missing dates");
  }
  return review;
}

function countOverdueAfterCap(
  master: Row,
  dates: Temporal.PlainDate[],
  now: Temporal.ZonedDateTime
) {
  const { dueOffset } = defaults(master);
  const today = now.toPlainDate();
  const context = { today, now, timeZone: now.timeZoneId };
  return dates.filter((startDate) =>
    isPastDue(
      {
        startDate,
        startTime: master.startTime,
        durationMinutes: master.durationMinutes,
        dueDate: dueOffset === null ? null : startDate.add({ days: dueOffset }),
      },
      context
    )
  ).length;
}

export function* legacySeries<T extends Row>(rows: T[]) {
  for (const owned of Map.groupBy(rows, (row) => row.userId).values()) {
    const groups = Map.groupBy(
      owned.filter((row) => row.seriesMasterId || row.recurrence),
      (row) => row.seriesMasterId ?? row.id
    );
    for (const [id, series] of groups) {
      yield { id, series };
    }
  }
}

export function auditTaskSeries(rows: Row[], now: Temporal.ZonedDateTime) {
  return Array.from(legacySeries(rows), ({ id, series }) => {
    try {
      return inspectSeries(id, series, now);
    } catch (error) {
      if (!(error instanceof RangeError)) {
        throw error;
      }
      return {
        seriesId: id,
        rows: series.length,
        completed: series.filter((row) => row.status === "done").length,
        review: ["invalid date or interval"],
      };
    }
  });
}
