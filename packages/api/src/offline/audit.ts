import { db } from "@kompose/db/legacy";
import { Temporal } from "temporal-polyfill";
import { auditColumns, auditTaskSeries } from "./task-series-audit";

const timeZone = process.argv[2];
if (!timeZone) {
  throw new Error("Pass the time zone to use for overdue tasks.");
}
const now = Temporal.Now.zonedDateTimeISO(timeZone);
try {
  const rows = await db.transaction(
    (tx) =>
      tx.query.taskTable.findMany({
        columns: auditColumns,
        where: {
          OR: [
            { seriesMasterId: { isNotNull: true } },
            { recurrence: { isNotNull: true } },
          ],
        },
        with: { tags: { columns: { id: true } } },
        orderBy: { id: "asc" },
      }),
    { accessMode: "read only" }
  );
  const series = auditTaskSeries(rows, now);
  console.log(
    JSON.stringify(
      {
        asOf: now.toString(),
        needsReview: series.filter((s) => s.review.length).length,
        series,
      },
      null,
      2
    )
  );
} finally {
  await db.$client.end();
}
