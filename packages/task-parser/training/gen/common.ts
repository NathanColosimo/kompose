/** Helpers shared by the gen scripts. */
import { existsSync } from "node:fs";
import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { Temporal } from "temporal-polyfill";
import type { TaskFields } from "../../src/fields";

/** The training/ directory. */
export const ROOT = new URL("../", import.meta.url).pathname;

/** The reference time of the training data's labels and checks. */
export const REFERENCE_NOW = Temporal.ZonedDateTime.from(
  "2026-10-23T10:00:00-04:00[America/New_York]"
);

/** Mulberry32: small seeded PRNG so plans are reproducible. */
export function rng(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function pick<T>(random: () => number, items: readonly T[]) {
  return items[Math.floor(random() * items.length)] as T;
}

export async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8"));
}

export async function readJsonl<T>(
  file: string,
  { optional = false } = {}
): Promise<T[]> {
  if (optional && !existsSync(file)) {
    return [];
  }
  return (await readFile(file, "utf8"))
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T);
}

export async function writeJsonl(file: string, rows: unknown[]) {
  await writeFile(file, rows.map((row) => `${JSON.stringify(row)}\n`).join(""));
}

/** Resuming skips finished batches, so publish the file only after the write succeeds. */
export async function writeBatch(file: string, batch: object) {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(batch));
  await rename(tmp, file);
}

/** The .json files in `dir`, sorted. */
export async function jsonFiles(dir: string) {
  return (await readdir(dir)).filter((file) => file.endsWith(".json")).sort();
}

/** Resolved task fields as JSON, with the chosen tags' names. */
export function plainFields(fields: TaskFields, tags: string[]) {
  return {
    description: fields.description,
    dueDate: fields.dueDate?.toString() ?? null,
    durationMinutes: fields.durationMinutes,
    links: fields.links,
    recurrence: fields.recurrence,
    startDate: fields.startDate?.toString() ?? null,
    startTime: fields.startTime?.toString() ?? null,
    tags,
    title: fields.title,
  };
}

const WEEKDAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

const DATE_FIELDS = [
  "startDate",
  "startTime",
  "dueDate",
  "durationMinutes",
  "recurrence",
] as const;

function withoutNulls(value: unknown) {
  return value && typeof value === "object"
    ? Object.fromEntries(
        Object.entries(value).filter(([, entry]) => entry !== null)
      )
    : null;
}

export function sortKeys(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      )
    : value;
}

/**
 * A recurrence as the task schema stores it: a weekly repeat without days
 * runs on the start's weekday, a monthly one on the start's day.
 */
function canonicalRecurrence(recurrence: unknown, startDate: unknown) {
  const rule = withoutNulls(recurrence);
  if (!rule) {
    return null;
  }
  if (typeof startDate === "string") {
    const start = Temporal.PlainDate.from(startDate);
    if (rule.freq === "WEEKLY" && !rule.byDay) {
      rule.byDay = [WEEKDAY_CODES[start.dayOfWeek - 1]];
    }
    if (rule.freq === "MONTHLY" && !rule.byMonthDay) {
      rule.byMonthDay = start.day;
    }
  }
  if (Array.isArray(rule.byDay)) {
    rule.byDay = [...rule.byDay].sort(
      (a, b) => WEEKDAY_CODES.indexOf(a) - WEEKDAY_CODES.indexOf(b)
    );
  }
  return sortKeys(rule);
}

/** The date fields where `a` and `b` differ. */
export function dateMismatches(
  a: Record<string, unknown>,
  b: Record<string, unknown>
) {
  return DATE_FIELDS.filter((field) =>
    field === "recurrence"
      ? JSON.stringify(canonicalRecurrence(a.recurrence, a.startDate)) !==
        JSON.stringify(canonicalRecurrence(b.recurrence, b.startDate))
      : JSON.stringify(a[field] ?? null) !== JSON.stringify(b[field] ?? null)
  );
}
