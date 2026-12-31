/**
 * End-to-end evaluation of an exported model through the TypeScript parser.
 * Usage: bun gen/evaluate.ts <run dir> [handwritten|holidays|test|test1r|test2|both]
 * Prints per-field accuracy and the first failures. src/accuracy.test.ts
 * holds the shipped model to its scores.
 */

import { isDeepStrictEqual } from "node:util";
import { file } from "bun";
import { Temporal } from "temporal-polyfill";
import type { TaskParser } from "../../src/parser";
import { createTaskParser } from "../../src/parser";
import { plainFields, ROOT, readJson, readJsonl } from "./common";

type Actual = ReturnType<typeof plainFields>;
/** Fields left out are expected empty. */
type Expected = Partial<Actual> & { title: string };

interface Case {
  expect: Expected;
  focus?: string;
  id: string;
  now: string;
  tags: string[];
  text: string;
}

const FIELDS = [
  "title",
  "description",
  "startDate",
  "startTime",
  "dueDate",
  "durationMinutes",
  "recurrence",
  "links",
  "tags",
] as const;
type Field = (typeof FIELDS)[number];

const PUNCTUATION = /[^\p{L}\p{N}]+/gu;

/** Titles and descriptions compare by their words: punctuation and case are style. */
function normalizeText(value: string | null | undefined) {
  return (value ?? "").replace(PUNCTUATION, " ").trim().toLowerCase();
}

const EDGE_WORDS = new Set(
  "a and at by for in my on or please pls the to".split(" ")
);

/** Words of a title or description without filler at either end. */
function coreWords(value: string | null | undefined) {
  const words = normalizeText(value).split(" ").filter(Boolean);
  while (words.length > 0 && EDGE_WORDS.has(words[0] as string)) {
    words.shift();
  }
  while (words.length > 0 && EDGE_WORDS.has(words.at(-1) as string)) {
    words.pop();
  }
  return words;
}

/**
 * Close enough to use as-is: the same words up to filler at the edges, or
 * 80%+ word overlap (a stray "when home" or "before the meeting").
 */
function closeEnough(
  expected: string | null | undefined,
  actual: string | null
) {
  const a = coreWords(expected);
  const b = coreWords(actual);
  if (a.length + b.length === 0) {
    return true;
  }
  const total = a.length + b.length;
  let shared = 0;
  for (const word of a) {
    const index = b.indexOf(word);
    if (index !== -1) {
      shared += 1;
      b.splice(index, 1);
    }
  }
  return (2 * shared) / total >= 0.8;
}

function equal(field: Field, expected: Expected, actual: Actual) {
  switch (field) {
    case "title":
    case "description":
      return normalizeText(expected[field]) === normalizeText(actual[field]);
    case "tags":
    case "links":
      return isDeepStrictEqual(
        (expected[field] ?? []).toSorted(),
        actual[field].toSorted()
      );
    case "recurrence":
      return isDeepStrictEqual(expected.recurrence ?? null, actual.recurrence);
    case "dueDate":
    case "durationMinutes":
    case "startDate":
    case "startTime":
      return (expected[field] ?? null) === actual[field];
  }
}

const JSON_SETS = ["handwritten", "holidays"];
const JSONL_SETS = ["test", "test1r", "test2"];

export async function loadCases(which = "both") {
  const sets: Record<string, Case[]> = {};
  const names = which === "both" ? [...JSON_SETS, ...JSONL_SETS] : [which];
  for (const name of names) {
    if (JSONL_SETS.includes(name)) {
      const rows = await readJsonl<{
        fields: Expected;
        focus: string;
        id: string;
        now: string;
        tagList: string[];
        text: string;
      }>(`${ROOT}testset/${name}.jsonl`);
      sets[name] = rows.map((row) => ({
        expect: row.fields,
        focus: row.focus,
        id: row.id,
        now: row.now,
        tags: row.tagList,
        text: row.text,
      }));
      continue;
    }
    if (!JSON_SETS.includes(name)) {
      throw new Error(`Unknown evaluation set: ${name}`);
    }
    const hand = await readJson<{
      cases: { expect: Expected; tags?: string[]; text: string }[];
      defaultTags: string[];
      now: string;
    }>(`${ROOT}testset/${name}.json`);
    sets[name] = hand.cases.map((c, index) => ({
      expect: c.expect,
      id: `${name}/${index}`,
      now: hand.now,
      tags: c.tags ?? hand.defaultTags,
      text: c.text,
    }));
  }
  return sets;
}

type Parse = (
  text: string,
  options: Required<NonNullable<Parameters<TaskParser>[1]>>
) => ReturnType<TaskParser>;

function assess(parse: Parse, c: Case) {
  const started = performance.now();
  const parsed = parse(c.text, {
    now: Temporal.ZonedDateTime.from(c.now),
    tags: c.tags.map((name) => ({ id: name, name })),
  });
  const elapsed = performance.now() - started;
  const actual = plainFields(
    parsed,
    parsed.tags.map((tag) => tag.name)
  );
  const wrong = FIELDS.filter((field) => !equal(field, c.expect, actual));
  const usable = wrong.every(
    (field) =>
      (field === "title" || field === "description") &&
      closeEnough(c.expect[field], actual[field])
  );
  function failure() {
    const spans = parsed.spans.map((s) => `[${s.label}:${s.text}]`).join(" ");
    return [
      `${c.id} ${JSON.stringify(c.text)} tags=${JSON.stringify(c.tags)}`,
      `  spans: ${spans}`,
      ...wrong.map(
        (field) =>
          `  ${field}: expected ${JSON.stringify(c.expect[field] ?? null)} got ${JSON.stringify(actual[field])}`
      ),
    ].join("\n");
  }
  return { elapsed, failure, focus: c.focus, usable, wrong };
}

function summarize(rows: ReturnType<typeof assess>[], show: number) {
  const misses = rows.filter((row) => row.wrong.length);
  return {
    count: rows.length,
    all: rows.length - misses.length,
    usable: rows.filter((row) => row.usable).length,
    correct: FIELDS.map(
      (field) =>
        rows.length - misses.filter((r) => r.wrong.includes(field)).length
    ),
    elapsed: rows.reduce((sum, row) => sum + row.elapsed, 0),
    failures: misses.slice(0, show).map((r) => r.failure()),
  };
}

export function score(parse: Parse, cases: Case[]) {
  return summarize(
    cases.map((c) => assess(parse, c)),
    0
  );
}

/** Each focus slice reuses the model predictions used in the whole-set score. */
export function* reports(parse: Parse, sets: Record<string, Case[]>, show = 0) {
  for (const [name, cases] of Object.entries(sets)) {
    const rows = cases.map((c) => assess(parse, c));
    yield { name, ...summarize(rows, show) };
    for (const [focus, group] of Object.entries(
      Object.groupBy(rows, (r) => r.focus ?? "")
    )) {
      if (focus && group) {
        yield {
          name: `${name}:${focus}`,
          ...summarize(group, name === "test" ? 0 : show),
        };
      }
    }
  }
}

if (import.meta.main) {
  const [run, which] = process.argv.slice(2);
  if (!run) {
    throw new Error("Usage: bun gen/evaluate.ts <run dir> [set]");
  }
  const sets = await loadCases(which);
  if (run === "--cases") {
    const cases = Object.values(sets).flat();
    console.log(JSON.stringify(cases.map(({ text, tags }) => [text, tags])));
    process.exit(0);
  }
  const show = Number(process.env.SHOW ?? 15);
  const parse = createTaskParser(
    await file(`${run}/task-parser.bin`).arrayBuffer()
  );
  for (const result of reports(parse, sets, show)) {
    const { name, count, all, usable, correct, elapsed, failures } = result;
    const pct = (n: number) => `${((100 * n) / count).toFixed(1)}%`;
    console.log(
      `\n== ${name}: ${count} cases, all fields right ${pct(all)}, usable ${pct(usable)}, ${(elapsed / count).toFixed(1)} ms/case`
    );
    console.log(correct.map((n, i) => `${FIELDS[i]} ${pct(n)}`).join(" | "));
    if (failures.length) {
      console.log(failures.join("\n"));
    }
  }
}
