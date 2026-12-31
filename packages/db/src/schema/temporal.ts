import { sql } from "drizzle-orm";
import { customType } from "drizzle-orm/pg-core";
import { Temporal } from "temporal-polyfill";
import { z } from "zod";

/** A `date` column, read and written as a `Temporal.PlainDate`. */
export const plainDate = customType<{
  data: Temporal.PlainDate;
  driverData: string;
}>({
  codec: "date:string",
  dataType: () => "date",
  fromDriver: (text) => Temporal.PlainDate.from(text),
  toDriver: String,
});

/** A `time` column, read and written as a `Temporal.PlainTime`. */
export const plainTime = customType<{
  data: Temporal.PlainTime;
  driverData: string;
}>({
  codec: "time",
  dataType: () => "time",
  fromDriver: (text) => Temporal.PlainTime.from(text),
  toDriver: String,
});

/**
 * A `timestamp` column, read and written as a `Temporal.Instant`. The column
 * has no time zone and holds UTC, which Postgres returns as
 * `2026-01-31 09:30:00`, or with a `T` for a row nested in another's JSON.
 */
export const instant = customType<{
  data: Temporal.Instant;
  driverData: string;
}>({
  codec: "timestamp:string",
  dataType: () => "timestamp",
  fromDriver: (text) => Temporal.Instant.from(`${text.replace(" ", "T")}Z`),
  toDriver: String,
});

export function createdAtColumn() {
  return instant("created_at")
    .notNull()
    .default(sql`now()`);
}

export function updatedAtColumn() {
  return instant("updated_at")
    .notNull()
    .default(sql`now()`)
    .$onUpdate(() => Temporal.Now.instant());
}

/**
 * A `timestamptz` column, read and written as a `Temporal.Instant`. The driver
 * hands it over as a `Date`: `@effect/sql-pg` fails on the
 * `timestamptz:string` codec. A row nested in another's JSON would arrive as
 * text instead, and no relation nests one today.
 */
export const instantTz = customType<{
  data: Temporal.Instant;
  driverData: string;
  driverOutput: Date;
}>({
  codec: "timestamptz",
  dataType: () => "timestamp with time zone",
  fromDriver: (date) => Temporal.Instant.fromEpochMilliseconds(date.getTime()),
  toDriver: String,
});

/**
 * A date or time in the API. It crosses as ISO text, which is all an agent
 * can send. From the apps, the RPC serializer has turned that text back into
 * the Temporal value before this runs, so both are accepted and a handler
 * only sees the value.
 *
 * Drizzle's zod helpers can't derive a schema for a custom column, so each
 * table passes these for its own.
 */
function temporalSchema<T>(
  type: (abstract new (...args: never[]) => T) & { from: (text: string) => T },
  // Its check must abort: after one that doesn't, an object's `refine` still
  // runs, and is handed the text.
  text: z.ZodType<string, string>,
  format?: "date" | "date-time"
) {
  return z
    .preprocess(
      (value: T | string) => (value instanceof type ? String(value) : value),
      text.transform((value) => type.from(value))
    )
    .meta({ type: "string", ...(format && { format }) });
}

export const plainDateSchema = temporalSchema(
  Temporal.PlainDate,
  z.iso.date({ abort: true }),
  "date"
);

// No format: JSON Schema's `time` is a time with a UTC offset, which a time of
// day doesn't have, and a strict client would refuse `08:00:00`.
export const plainTimeSchema = temporalSchema(
  Temporal.PlainTime,
  z.iso.time({ abort: true })
);

export const instantSchema = temporalSchema(
  Temporal.Instant,
  z.iso.datetime({ abort: true, offset: true }),
  "date-time"
);
