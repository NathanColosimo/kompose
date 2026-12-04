/**
 * Training inputs written by Sol in the test set's way (same prompt and
 * category mix, but training personas and tag lists), so the model also
 * learns from Sol's writing, not only Luna's. With `v2`, gpt-6.2-sol writes
 * the second generation's mix (FOCUS_V2) with a length per item.
 * Usage: [ENGLISH=1] bun gen/solwrite.ts <name> <calls> [concurrency] [seed] [v2|v3|v4|broad]
 * ENGLISH=1 asks for English inputs and leaves out the "other languages" focus.
 * Writes unlabelled batches to data/raw/<name>/ for gen/finalize.ts or
 * gen/label.ts.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pool } from "./codex";
import {
  FOCUS_CALLS,
  FOCUS_V2_CALLS,
  LENGTH_HINTS,
  pick,
  pickWriters,
  ROOT,
  readSeeds,
  rng,
  shuffled,
  writeInputs,
} from "./common";

const [
  name = "solwrite",
  callsArg = "600",
  concurrencyArg = "12",
  seedArg = "11",
  version = "v1",
] = process.argv.slice(2);
// v3, v4: the briefs in data/seeds/focus-<version>.json (each from an error
// analysis of the best model then), weighted by error count, mixed 70/30
// with the v2 foci.
const briefs = version === "v3" || version === "v4";
const v2 = briefs || version === "v2" || version === "broad";
const english = process.env.ENGLISH === "1";
const v2Calls = FOCUS_V2_CALLS.filter(
  (focus) => !(english && focus.startsWith("other languages"))
);
/**
 * broad: short everyday tasks for users with a few broad tags, where one
 * of them often clearly applies ("standup" → Work, "walk" → Health).
 */
const BROAD = [
  ["Work", "work", "💼 Work", "Job", "Office"],
  ["Personal", "personal", "Me", "🙂 Personal"],
  ["Home", "home", "🏠 Home", "House", "Household"],
  ["Health", "health", "Fitness", "💪 Health", "Wellness"],
  ["Family", "family", "Kids", "👨‍👩‍👧 Family"],
  ["Errands", "errands", "Shopping", "🛒 Errands"],
  ["Finance", "finance", "Money", "Bills", "💰 Finance"],
  ["Learning", "learning", "School", "Study", "📚 Learning"],
  ["Social", "Friends", "social"],
  ["Side project", "side hustle", "Projects"],
];
const BROAD_FOCUS =
  "broad tags: short everyday tasks (most 2-8 words) for people with only a few broad tags. Most tasks should clearly belong to exactly one of their tags by what the activity is, without naming it (standup, 1:1 with a coworker, review a PR, board slides → work; walk, gym, dentist → health; groceries, pick up dry cleaning → errands; pay rent → finance), some clearly to none, and a few that could fit two where only one is right. Vary verbs, dates, times and durations as people really type them.";
const briefCalls = briefs
  ? (
      JSON.parse(
        await readFile(`${ROOT}data/seeds/focus-${version}.json`, "utf8")
      ) as { focus: string; weight: number }[]
    ).flatMap(({ focus, weight }) =>
      Array.from({ length: weight }, () => focus)
    )
  : [];
const random = rng(Number(seedArg));
const seeds = await readSeeds("train");
const ownTagsFile = `${ROOT}data/seeds/persona-tags.json`;
const ownTags = existsSync(ownTagsFile)
  ? (JSON.parse(await readFile(ownTagsFile, "utf8")) as Record<
      string,
      string[]
    >)
  : undefined;
const dir = `${ROOT}data/raw/${name}/`;
await mkdir(dir, { recursive: true });

function broadTags() {
  const groups = shuffled(random, BROAD).slice(0, 2 + Math.floor(random() * 5));
  return groups.map((group) => pick(random, group));
}

function pickFocus() {
  if (version === "broad") {
    return BROAD_FOCUS;
  }
  if (briefCalls.length > 0 && random() < 0.7) {
    return pick(random, briefCalls);
  }
  return pick(random, v2 ? v2Calls : FOCUS_CALLS);
}

// Plan every call up front so a rerun resumes with the same plan.
const calls = Array.from({ length: Number(callsArg) }, (_, call) => ({
  call,
  focus: pickFocus(),
  items: pickWriters(random, seeds, v2 ? ownTags : undefined).map((writer) => {
    if (version === "broad") {
      return { ...writer, length: "short (2-8 words)", tagList: broadTags() };
    }
    return v2 ? { ...writer, length: pick(random, LENGTH_HINTS) } : writer;
  }),
}));

await pool(
  "call",
  calls.map(({ call, focus, items }) => async () => {
    const file = `${dir}${String(call).padStart(5, "0")}.json`;
    if (existsSync(file)) {
      return;
    }
    const output = (
      await writeInputs(
        focus,
        items,
        v2 ? "gpt-6.2-sol" : "gpt-6.1-sol",
        english
      )
    ).map(({ item, text }) => ({
      marked: text,
      slot: item,
      tags: [],
    }));
    const slots = items.map((item) => ({
      focus,
      persona: item.persona,
      tags: item.tagList,
    }));
    await writeFile(file, JSON.stringify({ output, slots }));
  }),
  Number(concurrencyArg)
);
await writeFile(
  `${ROOT}data/raw/${name}.done`,
  `${new Date().toISOString()}\n`
);
console.log("solwrite done");
