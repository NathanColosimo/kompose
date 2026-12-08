/** Two blind passes label each batch. A third judges disagreements. */

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { codexJson, itemsSchema, pool } from "./codex";
import { jsonFiles, ROOT, readJson, writeBatch } from "./common";
import { cleanMarkup } from "./validate";

const [name, concurrency = "16"] = process.argv.slice(2);
if (!name) {
  throw new Error("Usage: bun gen/label.ts <name> [concurrency]");
}
const rawDir = `${ROOT}data/raw/${name}/`;
const outDir = `${ROOT}data/final/${name}/`;
await mkdir(outDir, { recursive: true });
const guide = await readFile(`${ROOT}SPEC.md`, "utf8");

interface Label {
  marked: string;
  tags: string[];
}
interface Item {
  tagList: string[];
  text: string;
  votes?: [Label, Label];
}
interface RawBatch {
  output: { marked: string; slot: number }[];
  slots: { tags: string[] }[];
}

const schema = itemsSchema({
  marked: { type: "string" },
  tags: { items: { type: "string" }, type: "array" },
});

async function annotate(items: Item[], judging = false) {
  const labels = new Map<Item, Label>();
  if (!items.length) {
    return labels;
  }
  const job = judging
    ? "Two annotators disagreed. Decide the correct labelling. Pick either answer, combine them, or write your own."
    : "Label each item's text exactly as the spec requires and choose its tags.";
  const prompt = `You label training data for a task-parsing model. Do not run any commands; answer only with the JSON object.

${guide}

${job}
- Your markup's plain text must equal the item's text exactly, character for character. Only insert [X: and ].
- Every word about the task itself is inside T or D. Every hashtag and @context is G.
- Tags only from that item's list, spelled exactly, and only when the spec's rules justify them.
Return one entry per item with "item" set to its number.

${items.map(({ text, tagList, votes }, index) => `Item ${index + 1}\n  tags list: ${JSON.stringify(tagList)}\n  text: ${JSON.stringify(text)}${votes ? `\n  annotators: ${JSON.stringify(votes)}` : ""}`).join("\n\n")}`;
  const result = await codexJson<{ items: (Label & { item: number })[] }>({
    effort: judging ? "xhigh" : "high",
    prompt,
    schema,
  });
  for (const { item, marked, tags } of result.items) {
    const input = items[item - 1];
    if (input) {
      try {
        if (cleanMarkup(marked).text === input.text) {
          labels.set(input, { marked, tags });
        }
      } catch {
        // An invalid annotation cannot vote.
      }
    }
  }
  return labels;
}

/** Filler boundaries do not affect task fields. */
function meaning({ marked, tags }: Label) {
  const { spans } = cleanMarkup(marked);
  return JSON.stringify([
    spans.filter((s) => s.label !== "F").map((s) => [s.label, s.start, s.end]),
    [...new Set(tags.map((tag) => tag.toLowerCase()))].sort(),
  ]);
}

async function label(file: string) {
  const { output, slots } = await readJson<RawBatch>(rawDir + file);
  const items = output.flatMap(({ marked, slot }): Item[] => {
    const tagList = slots[slot - 1]?.tags;
    const text = marked.trim();
    return tagList && text && !text.includes("[") && !text.includes("]")
      ? [{ tagList, text }]
      : [];
  });
  const [a, b] = await Promise.all([
    annotate(items),
    annotate(items.toReversed()),
  ]);
  const final: (Label & { tagList: string[] })[] = [];
  const disputed: Item[] = [];
  for (const item of items) {
    const first = a.get(item);
    const second = b.get(item);
    if (!(first && second)) {
      continue;
    }
    if (meaning(first) === meaning(second)) {
      final.push({ ...first, tagList: item.tagList });
    } else {
      disputed.push({ ...item, votes: [first, second] });
    }
  }
  const judged = await annotate(disputed, true);
  for (const item of disputed) {
    const verdict = judged.get(item);
    if (verdict) {
      final.push({ ...verdict, tagList: item.tagList });
    }
  }
  await writeBatch(outDir + file, { items: final });
}

const todo = (await jsonFiles(rawDir)).filter(
  (file) => !existsSync(outDir + file)
);
await pool(
  "label",
  todo.map((file) => () => label(file)),
  Number(concurrency)
);
