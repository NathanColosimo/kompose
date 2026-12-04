/**
 * Write English inputs using the v4 mix of error-analysis briefs and general
 * categories. Usage: bun gen/solwrite.ts <name> <calls> [concurrency] [seed]
 * Resumes missing batches in data/raw/<name>/ for gen/label.ts.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pool } from "./codex";
import {
  FOCUS_CALLS,
  LENGTH_HINTS,
  pick,
  pickWriters,
  ROOT,
  readSeeds,
  rng,
  writeInputs,
} from "./common";

const [name, callsArg, concurrencyArg = "12", seedArg = "11", ...extra] =
  process.argv.slice(2);
const count = Number(callsArg);
if (!(name && Number.isSafeInteger(count)) || count < 1 || extra.length > 0) {
  throw new Error(
    "Usage: bun gen/solwrite.ts <name> <calls> [concurrency] [seed]"
  );
}

const briefs = (
  JSON.parse(await readFile(`${ROOT}data/seeds/focus-v4.json`, "utf8")) as {
    focus: string;
    weight: number;
  }[]
).flatMap(({ focus, weight }) => Array.from({ length: weight }, () => focus));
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

// Plan before skipping existing files so retries use the same prompts.
const jobs = Array.from({ length: count }, (_, call) => {
  const focus = pick(
    random,
    briefs.length > 0 && random() < 0.7 ? briefs : FOCUS_CALLS
  );
  const items = pickWriters(random, seeds, ownTags).map((writer) => ({
    ...writer,
    length: pick(random, LENGTH_HINTS),
  }));
  return async () => {
    const file = `${dir}${String(call).padStart(5, "0")}.json`;
    if (existsSync(file)) {
      return;
    }
    const output = (await writeInputs(focus, items)).map(({ item, text }) => ({
      marked: text,
      slot: item,
    }));
    const slots = items.map(({ persona, tagList }) => ({
      focus,
      persona,
      tags: tagList,
    }));
    await writeFile(file, JSON.stringify({ output, slots }));
  };
});

const results = await pool("write", jobs, Number(concurrencyArg));
if (results.some((result) => result instanceof Error)) {
  throw new Error("Writing failed. Rerun with the same arguments to resume.");
}
