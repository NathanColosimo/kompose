/** Helpers shared by the gen scripts. */
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { Temporal } from "temporal-polyfill";
import type { TaskFields } from "../../src/fields";
import { parseMarkup } from "../../src/spans";
import { codexJson } from "./codex";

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

/** `items` in consecutive groups of `size`. */
export function chunks<T>(items: T[], size: number) {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size)
  );
}

/** Rows of a JSONL file; none if it doesn't exist yet. */
export async function readJsonl<T>(file: string): Promise<T[]> {
  if (!existsSync(file)) {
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

/** The .json files in `dir`, sorted. */
export async function jsonFiles(dir: string) {
  return (await readdir(dir)).filter((file) => file.endsWith(".json")).sort();
}

/**
 * A data/raw batch from gen/solwrite.ts. Drafts reference 1-based slots.
 */
export interface RawBatch {
  output: { marked: string; slot: number }[];
  slots: { tags: string[] }[];
}

export interface Persona {
  description: string;
  writingHabits: string;
}

/**
 * Tag lists and personas from gen/seeds.ts, as gen/split.ts divided them
 * (personas.json is the train split).
 */
export async function readSeeds(split: "test" | "train") {
  const seeds = `${ROOT}data/seeds/`;
  const tagSets = JSON.parse(await readFile(`${seeds}split.json`, "utf8"))[
    split
  ] as string[][];
  const personas = JSON.parse(
    await readFile(
      `${seeds}${split === "test" ? "personas-test" : "personas"}.json`,
      "utf8"
    )
  ) as Persona[];
  return { personas, tagSets };
}

/**
 * Ten writers for one writeInputs call, each a persona and a shuffled tag
 * list. With archived `ownTags`, a persona usually gets its own
 * fitting list, sometimes with an unrelated tag or two mixed in.
 */
export function pickWriters(
  random: () => number,
  { personas, tagSets }: { personas: Persona[]; tagSets: string[][] },
  ownTags?: Record<string, string[]>
) {
  return Array.from({ length: 10 }, () => {
    const persona = pick(random, personas);
    const own = ownTags?.[persona.description];
    let tags = pick(random, tagSets);
    if (own && random() < 0.65) {
      tags =
        random() < 0.3 ? [...own, ...pick(random, tagSets).slice(0, 2)] : own;
    }
    return {
      persona,
      tagList: [...new Set(tags)].sort(() => random() - 0.5),
    };
  });
}

/** A Codex answer schema: `{[key]: [{...properties}]}`, all required. */
export function listSchema(key: string, properties: Record<string, object>) {
  return {
    additionalProperties: false,
    properties: {
      [key]: {
        items: {
          additionalProperties: false,
          properties,
          required: Object.keys(properties),
          type: "object",
        },
        type: "array",
      },
    },
    required: [key],
    type: "object",
  };
}

/** `{items: [{item, ...properties}]}`: one answer per numbered item. */
export function itemsSchema(properties: Record<string, object>) {
  return listSchema("items", { item: { type: "integer" }, ...properties });
}

/** Whether `marked` is valid markup of exactly `text`. */
export function isMarkupOf(marked: string, text: string) {
  try {
    return parseMarkup(marked).text === text;
  } catch {
    return false;
  }
}

export function labelGuide(spec: string) {
  return `${spec}\n## Reference examples (correct)\n\ntags list ["Work","Family","Health"]
[F:remind me to] [T:call mom about the trip] [S:tmrw at 4] for [M:30 min], [D:ask her to bring the passports]
→ tags ["Family"]

tags list ["work","personal","side hustle"]
[T:finish q3 deck] by [U:thursday] [G:#work]
→ tags ["work"]

tags list ["💼 Job","🏠 Home"]
[T:standup] [R:every weekday at 9:30] [M:15m]
→ tags ["💼 Job"]

tags list ["Finance","Home","Errands"]
[T:pay rent] [R:every month] by [U:the 1st]
→ tags ["Finance"]

tags list ["Work","Fitness"]
[S:next tue] [T:watch the new Friday Night Lights doc] [L:youtube.com/watch?v=x7Kp2]
→ tags []

tags list ["Pets","Home","Money"]
[F:ok so um i gotta] [T:book the vet for biscuit] [F:like] sometime [S:next week] [F:probably] [M:an hour] and [D:ask about the itchy ears thing]
→ tags ["Pets"]

tags list ["Clients","Admin","Personal"]
[G:clients]: [T:send invoice to Hartwell] [U:eow]
→ tags ["Clients"]

tags list ["reading","school"]
[T:read 1984 for book club] before [U:march 3]
→ tags ["reading"]

tags list ["Research","Teaching","Admin"]
[T:draft the grant proposal] starting [S:monday], due [U:the 15th], [M:2-3 hours]
→ tags ["Research"]

tags list ["Home","Work"]
[T:call the landlord] when i get a chance [G:#apartment]
→ tags []

tags list ["health","work","learning"]
[T:gym] [R:mon wed fri at 6am]
→ tags ["health"]

tags list ["Errands","Sports","Family"]
[T:buy a 2 hour parking pass for saturday's game] [S:tonight]
→ tags ["Errands"]`;
}

export const LABELS_SCHEMA = itemsSchema({
  marked: { type: "string" },
  tags: { items: { type: "string" }, type: "array" },
});

// --- inputs written like real quick-add text (test set and gen/solwrite.ts)

/** Categories of input and how many 10-item calls each gets. */
const FOCUS: [string, number][] = [
  [
    "everyday: what this person would really type on an ordinary day, any mix of fields",
    50,
  ],
  [
    "voice: dictated on the go, rambling, spoken numbers and times, no punctuation",
    10,
  ],
  ["minimal: a few words, maybe one date or tag", 8],
  [
    "dense: title, description, start, deadline, duration, tag and maybe a link all in one",
    8,
  ],
  [
    "recurring: tasks that repeat, with days, times, intervals, end dates, or anchors",
    10,
  ],
  [
    "deadlines vs starts: tasks where telling 'when I'll do it' from 'when it's due' is subtle",
    8,
  ],
  [
    "tag judgment: tasks where deciding which of the user's tags apply (if any) needs care, including near-misses and confusable tag names",
    12,
  ],
  [
    "traps: words that look like dates, times, durations or tags but are part of the title (names, titles of works, product names, numbers)",
    12,
  ],
  [
    "messy: typos, abbreviations, slang, odd spacing and punctuation, emoji",
    10,
  ],
  ["links: pasted URLs or bare domains with surrounding words", 6],
  ["brain dumps: two or three sentences of context around one task", 8],
  ["power users: hashtags, compact times (3p, 1530), parentheses, prefixes", 6],
  [
    "phone shorthand: lowercase SMS style with 2moro, 2nite, tmr, tmrw, nxt wk, b4, w/, wknd, thurs, eod, eow, cob, asap, and dropped words",
    10,
  ],
  [
    "self-corrections: the person changes a date, time, duration or detail mid-sentence ('thursday no wait friday', 'at 3 actually make it 4', 'not 30 mins, 45')",
    6,
  ],
  [
    "decoy dates: the text mentions dates or times of OTHER things (past events, someone else's appointment, options offered to someone, when a store opens) besides or instead of when the task happens",
    10,
  ],
  [
    "names and works: titles of films, songs, books, shows, products, people named April/May/June/August, places, streets and teams containing date, time, number or holiday words",
    8,
  ],
  [
    "identifiers: tasks that start with a person, assignee, client, account number, ticket id, filename, site or project prefix that must stay in the title",
    8,
  ],
  [
    "tag homonyms: the user's tags include everyday words, and the task uses that word in a different sense (or the same sense); also abbreviations and translations of tag names",
    10,
  ],
  [
    "implied tags: tasks whose category is obvious from the activity (gym, PR review, groceries, dentist, rent) with a tag list that has (or lacks) a fitting tag",
    8,
  ],
  [
    "time zones and holidays: meetings in another city's or zone's time ('3pm PT', '9am london time', 'central time'), and tasks on or around holidays (xmas eve, new years, memorial day, thanksgiving, diwali, lunar new year)",
    6,
  ],
  [
    "ranges and approximations: time ranges (2-3pm, from 10 to 11:30), duration ranges (10-15 min, an hour or two), 'around 5', '5ish', 'quarter of an hour', 'half past 3', 'ten to eight'",
    6,
  ],
  [
    "links in odd places: URLs in parentheses, at the very start, with trailing punctuation, two links, links with only 'read this' or 'look at' as the task",
    4,
  ],
  [
    "phrasal verbs and prepositions before times: 'turn the oven on at 4', 'drop off at 5', 'log in at 9', 'sign up by friday', 'check in on mom tomorrow'",
    4,
  ],
  [
    "unusual recurrence: every other week, every 3 months, each quarter, annually on a date, every single day, weekdays only, until a date, for N times, every 2nd tuesday",
    6,
  ],
];
export const FOCUS_CALLS = FOCUS.flatMap(([focus, count]) =>
  Array.from({ length: count }, () => focus)
);

/** How long each written input should be, so short everyday inputs dominate. */
const LENGTHS: [string, number][] = [
  ["very short (1-4 words)", 2],
  ["short (5-10 words)", 4],
  ["medium (11-20 words)", 3],
  ["long (21-45 words)", 1],
];
export const LENGTH_HINTS = LENGTHS.flatMap(([hint, count]) =>
  Array.from({ length: count }, () => hint)
);

const BRACKET = /[[\]]/u;

/** Write one English input per item in that person's voice. */
export async function writeInputs(
  focus: string,
  items: { length: string; persona: Persona; tagList: string[] }[]
) {
  const prompt = `You write realistic inputs for a quick-add box that turns free text into a task. Do not run any commands; answer only with the JSON object.

Each input is what one specific person would type or dictate to create ONE task. They also have a list of tags in their task manager; inputs may refer to those tags or to things a tag covers, but often don't.
Focus for this batch: ${focus}

Write one input per item, in that person's voice. Vary length, structure and vocabulary; avoid formulaic openings. Never use square brackets. Write every input in English (names and the odd borrowed word may come from anywhere). The fields such a box can capture are: title, description/notes, start date/time, due date, duration, repeat schedule, links, and the person's tags.

${items.map((item, index) => `Item ${index + 1}\n  person: ${item.persona.description} ${item.persona.writingHabits}\n  their tags: ${JSON.stringify(item.tagList)}\n  length: ${item.length}`).join("\n\n")}`;
  const result = await codexJson<{ items: { item: number; text: string }[] }>({
    effort: "high",
    prompt,
    schema: itemsSchema({ text: { type: "string" } }),
  });
  return result.items.flatMap(({ item, text }) => {
    const trimmed = text.trim();
    return items[item - 1] && trimmed && !BRACKET.test(trimmed)
      ? [{ item, text: trimmed }]
      : [];
  });
}

// --- expected date fields (test set and date benchmark) -------------------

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

/** Labelled items and when each was typed, as the field prompts list them. */
export function datedItems(rows: { marked: string; now: string }[]) {
  return rows
    .map(
      (row, index) =>
        `Item ${index + 1}\n  now: ${row.now} (${Temporal.ZonedDateTime.from(row.now).toLocaleString("en-US", { weekday: "long" })})\n  labelled: ${row.marked}`
    )
    .join("\n\n");
}

const WEEKDAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

const DATE_FIELDS = [
  "startDate",
  "startTime",
  "dueDate",
  "durationMinutes",
  "recurrence",
] as const;

/** The date fields of a Codex answer, in the task schema's recurrence. */
export const DATE_FIELDS_SCHEMA = itemsSchema({
  dueDate: { type: ["string", "null"] },
  durationMinutes: { type: ["integer", "null"] },
  recurrence: {
    anyOf: [
      { type: "null" },
      {
        additionalProperties: false,
        properties: {
          byDay: {
            items: { enum: WEEKDAY_CODES, type: "string" },
            type: ["array", "null"],
          },
          byMonthDay: { type: ["integer", "null"] },
          count: { type: ["integer", "null"] },
          freq: {
            enum: ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"],
            type: "string",
          },
          interval: { type: "integer" },
          until: { type: ["string", "null"] },
        },
        required: ["freq", "interval", "byDay", "byMonthDay", "count", "until"],
        type: "object",
      },
    ],
  },
  startDate: { type: ["string", "null"] },
  startTime: { type: ["string", "null"] },
});

/** Codex's answer for one item, with null recurrence keys dropped as the resolver does. */
export function answeredFields({
  item: _,
  ...fields
}: Record<string, unknown> & { item: number }) {
  return { ...fields, recurrence: withoutNulls(fields.recurrence) };
}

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
