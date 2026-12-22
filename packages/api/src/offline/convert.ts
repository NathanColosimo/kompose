import { db } from "@kompose/db/legacy";
import { taskTagTable } from "@kompose/db/schema/tag";
import { taskTable } from "@kompose/db/schema/task";
import { inArray, sql } from "drizzle-orm";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import {
  auditTaskSeries,
  legacySeries,
  needsSnapshot,
  sameDefaults,
} from "./task-series-audit";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Task = typeof taskTable.$inferSelect & { tags: { id: string }[] };

// A bare legacy ID must stay invalid, including when a saved edit is
// detached later. Genuine standalone tasks never enter this conversion.
function copyTask(row: Task, seriesId: string | null) {
  const { tags, templateId, ...fields } = row;
  return {
    ...fields,
    id: uuidv7(),
    tags,
    seriesMasterId: null,
    isException: false,
    recurrence: null,
    seriesId,
    originalDate: seriesId ? row.startDate : null,
  };
}

async function convert(tx: Transaction, rows: Task[], standalone: boolean) {
  const master = standalone
    ? undefined
    : rows.find((row) => row.id === row.seriesMasterId);
  if (!(standalone || (master?.startDate && master.recurrence))) {
    throw new Error("Missing dated master");
  }
  const template = master && {
    ...copyTask(master, null),
    recurrence: master.recurrence,
    status: "todo" as const,
    completedAt: null,
  };
  const saved = master
    ? rows.filter((row) => needsSnapshot(master, row))
    : rows;
  const copies = saved.map((row) => copyTask(row, template?.id ?? null));
  const tasks = template ? [template, ...copies] : copies;
  await tx.insert(taskTable).values(tasks.map(({ tags, ...task }) => task));
  const links = tasks.flatMap((task) =>
    task.tags.map((tag) => ({ taskId: task.id, tagId: tag.id }))
  );
  if (links.length) {
    await tx.insert(taskTagTable).values(links);
  }
  await tx.delete(taskTable).where(
    inArray(
      taskTable.id,
      rows.map((row) => row.id)
    )
  );
  const stored = await tx.query.taskTable.findMany({
    where: { id: { in: tasks.map((task) => task.id) } },
    with: { tags: { columns: { id: true } } },
  });
  const expected = new Map(tasks.map((row) => [row.id, row]));
  if (
    stored.length !== tasks.length ||
    stored.some((row) => {
      const previous = expected.get(row.id);
      return (
        !previous ||
        String(row.startDate) !== String(previous.startDate) ||
        String(row.originalDate) !== String(previous.originalDate) ||
        row.status !== previous.status ||
        String(row.completedAt) !== String(previous.completedAt) ||
        !sameDefaults(previous, row)
      );
    })
  ) {
    throw new Error("Saved tasks differ from the audit");
  }
}

export async function convertTaskSeries(
  tx: Transaction,
  now: Temporal.ZonedDateTime,
  standaloneIds: string[]
) {
  await tx.execute(sql`lock table task, task_tag in share row exclusive mode`);
  const rows = await tx.query.taskTable.findMany({
    where: {
      OR: [
        { seriesMasterId: { isNotNull: true } },
        { recurrence: { isNotNull: true } },
        { seriesId: { isNotNull: true } },
      ],
    },
    with: { tags: { columns: { id: true } } },
  });
  if (rows.some((row) => row.seriesId)) {
    throw new Error(
      "Occurrence rows already exist. Convert a legacy database only."
    );
  }
  const reports = auditTaskSeries(rows, now);
  const ambiguous = new Set(
    reports
      .filter((report) => report.review.length)
      .map((report) => report.seriesId)
  );
  if (
    ambiguous.size !== standaloneIds.length ||
    [...ambiguous].some((id) => !standaloneIds.includes(id))
  ) {
    throw new Error(
      "Review the audit and supply exactly the ambiguous series IDs to preserve as standalone tasks."
    );
  }
  for (const { id, series } of legacySeries(rows)) {
    // biome-ignore lint/performance/noAwaitInLoops: one migration transaction, one series at a time
    await convert(tx, series, ambiguous.has(id));
  }
  const remaining = await tx.query.taskTable.findFirst({
    where: { seriesMasterId: { isNotNull: true } },
  });
  if (remaining) {
    throw new Error("Unconverted series remain");
  }
  return { series: reports.length, standaloneSeries: ambiguous.size };
}

if (import.meta.main) {
  const [zone, mode, ...standaloneIds] = process.argv.slice(2);
  if (!zone || mode !== "--apply") {
    throw new Error(
      "Usage: convert:task-series TIMEZONE --apply [reviewed standalone series IDs...]"
    );
  }
  try {
    const now = Temporal.Now.zonedDateTimeISO(zone);
    console.log(
      await db.transaction((tx) => convertTaskSeries(tx, now, standaloneIds))
    );
  } finally {
    await db.$client.end();
  }
}
