/**
 * Write English inputs using the v4 mix of error-analysis briefs and general
 * categories. Usage: bun gen/solwrite.ts <name> <calls> [concurrency] [seed]
 * Resumes missing batches in data/raw/<name>/ for gen/label.ts.
 */

import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { codexJson, itemsSchema, pool } from "./codex";
import { pick, ROOT, readJson, rng, writeBatch } from "./common";

interface Persona {
  description: string;
  writingHabits: string;
}

/** Categories of input and how many 10-item calls each gets. */
function weighted(entries: [string, number][]) {
  return entries.flatMap(([value, weight]) =>
    Array.from({ length: weight }, () => value)
  );
}

const FOCUS = weighted([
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
    "tag homonyms: the user's tags include everyday words, and the task uses that word in a different sense (or the same sense); also abbreviations of tag names",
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
]);

/** How long each written input should be, so short everyday inputs dominate. */
const LENGTHS = weighted([
  ["very short (1-4 words)", 2],
  ["short (5-10 words)", 4],
  ["medium (11-20 words)", 3],
  ["long (21-45 words)", 1],
]);

const BRACKET = /[[\]]/u;

/** Write one English input per item in that person's voice. */
async function writeInputs(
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
      ? [{ slot: item, marked: trimmed }]
      : [];
  });
}

const [name, callsArg, concurrencyArg = "12", seedArg = "11", ...extra] =
  process.argv.slice(2);
const calls = Number(callsArg);
if (!(name && Number.isSafeInteger(calls)) || calls < 1 || extra.length > 0) {
  throw new Error(
    "Usage: bun gen/solwrite.ts <name> <calls> [concurrency] [seed]"
  );
}

const random = rng(Number(seedArg));
const seedDir = `${ROOT}data/seeds/`;
const focusBriefs = await readJson<{ focus: string; weight: number }[]>(
  `${seedDir}focus-v4.json`
);
const briefs = weighted(
  focusBriefs.map(({ focus, weight }) => [focus, weight])
);
const { train: tagSets } = await readJson<{ train: string[][] }>(
  `${seedDir}split.json`
);
const personas = await readJson<Persona[]>(`${seedDir}personas.json`);
const ownTagsFile = `${seedDir}persona-tags.json`;
const ownTags = existsSync(ownTagsFile)
  ? await readJson<Record<string, string[]>>(ownTagsFile)
  : {};

function pickWriter() {
  const persona = pick(random, personas);
  const own = ownTags[persona.description];
  let tags = pick(random, tagSets);
  if (own && random() < 0.65) {
    tags =
      random() < 0.3 ? [...own, ...pick(random, tagSets).slice(0, 2)] : own;
  }
  return { persona, tagList: [...new Set(tags)].sort(() => random() - 0.5) };
}

const dir = `${ROOT}data/raw/${name}/`;
await mkdir(dir, { recursive: true });

// Plan before skipping existing files so retries use the same prompts.
const jobs = Array.from({ length: calls }, (_, call) => {
  const focus = pick(
    random,
    briefs.length > 0 && random() < 0.7 ? briefs : FOCUS
  );
  const items = Array.from({ length: 10 }, pickWriter).map((writer) => ({
    ...writer,
    length: pick(random, LENGTHS),
  }));
  return async () => {
    const file = `${dir}${String(call).padStart(5, "0")}.json`;
    if (existsSync(file)) {
      return;
    }
    const output = await writeInputs(focus, items);
    const slots = items.map(({ tagList }) => ({ tags: tagList }));
    await writeBatch(file, { output, slots });
  };
});

await pool("write", jobs, Number(concurrencyArg));
