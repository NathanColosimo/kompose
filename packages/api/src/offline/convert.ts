import { db } from "@kompose/db/legacy";
import { taskTagTable } from "@kompose/db/schema/tag";
import { taskTable } from "@kompose/db/schema/task";
import { and, eq, inArray, sql } from "drizzle-orm";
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

const clearLegacy = {
  seriesMasterId: null,
  isException: false,
  recurrence: null,
  updatedAt: sql`${taskTable.updatedAt}`,
};

async function convert(tx: Transaction, rows: Task[], standalone: boolean) {
  const ids = rows.map((row) => row.id);
  if (standalone) {
    await tx
      .update(taskTable)
      .set(clearLegacy)
      .where(inArray(taskTable.id, ids));
    return;
  }
  const master = rows.find((row) => row.id === row.seriesMasterId);
  if (!(master?.startDate && master.recurrence)) {
    throw new Error("Missing dated master");
  }
  const id = uuidv7();
  const { tags, templateId, ...fields } = master;
  await tx.insert(taskTable).values({
    ...fields,
    id,
    seriesMasterId: null,
    isException: false,
    status: "todo",
    completedAt: null,
  });
  if (tags.length) {
    await tx
      .insert(taskTagTable)
      .values(tags.map((tag) => ({ tagId: tag.id, taskId: id })));
  }
  const snapshots = rows.filter((row) => needsSnapshot(master, row));
  if (snapshots.length) {
    await tx
      .update(taskTable)
      .set({
        ...clearLegacy,
        seriesId: id,
        originalDate: sql`${taskTable.startDate}`,
      })
      .where(
        inArray(
          taskTable.id,
          snapshots.map((row) => row.id)
        )
      );
  }
  // Only rows still attached to the old master are redundant.
  await tx
    .delete(taskTable)
    .where(
      and(
        eq(taskTable.userId, master.userId),
        eq(taskTable.seriesMasterId, master.id)
      )
    );
  const stored = await tx.query.taskTable.findMany({
    where: { seriesId: id },
    with: { tags: { columns: { id: true } } },
  });
  const expected = new Map(snapshots.map((row) => [row.id, row]));
  if (
    stored.length !== snapshots.length ||
    stored.some((row) => {
      const previous = expected.get(row.id);
      return (
        !(
          previous?.startDate && row.originalDate?.equals(previous.startDate)
        ) ||
        row.status !== previous.status ||
        String(row.completedAt) !== String(previous.completedAt) ||
        !sameDefaults(previous, row)
      );
    })
  ) {
    throw new Error("Saved occurrences differ from the audit");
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
