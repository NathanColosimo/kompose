/**
 * Final labels by agreement: gpt-6.2-sol labels every input twice, blind and
 * in opposite orders; where the two disagree on the fields (spans other than
 * F, or tags), a third xhigh call sees both and decides.
 * Usage: bun gen/label.ts <name> [concurrency]
 * Reads data/raw/<name>/*.json (gen/solwrite.ts), writes data/final/<name>/
 * for gen/validate.ts, following the writer until it's done.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { codexJson, pool } from "./codex";
import type { RawBatch } from "./common";
import { isMarkupOf, jsonFiles, LABELS_SCHEMA, ROOT } from "./common";
import { EXAMPLES } from "./examples";
import { meaning } from "./validate";

const MODEL = "gpt-6.2-sol";
const [name = "train", concurrencyArg = "16"] = process.argv.slice(2);
const rawDir = `${ROOT}data/raw/${name}/`;
const outDir = `${ROOT}data/final/${name}/`;
await mkdir(outDir, { recursive: true });
const spec = await readFile(`${ROOT}SPEC.md`, "utf8");

interface Item {
  tagList: string[];
  text: string;
}
interface Labelled {
  marked: string;
  tags: string[];
}

const RULES = `- Your markup's plain text must equal the item's text exactly, character for character. Only insert [X: and ].
- Every word about the task itself is inside T or D. Every hashtag and @context is G.
- Tags only from that item's list, spelled exactly, and only when the spec's rules justify them.
Return one entry per item with "item" set to its number.`;

function itemList(items: Item[], extra?: (index: number) => string) {
  return items
    .map(
      (item, index) =>
        `Item ${index + 1}\n  tags list: ${JSON.stringify(item.tagList)}\n  text: ${JSON.stringify(item.text)}${extra ? extra(index) : ""}`
    )
    .join("\n\n");
}

/** One blind labelling of `items`, in the given order. */
async function labelOnce(items: Item[], order: number[]) {
  const ordered = order.map((index) => items[index] as Item);
  const prompt = `You label training data for a task-parsing model. Do not run any commands; answer only with the JSON object.

${spec}

## Reference examples (correct)

${EXAMPLES}

## Your job

For each item, label its text exactly as the spec requires and choose its tags.
${RULES}

${itemList(ordered)}`;
  const result = await codexJson<{ items: (Labelled & { item: number })[] }>({
    effort: "high",
    model: MODEL,
    prompt,
    schema: LABELS_SCHEMA,
  });
  const labels: (Labelled | undefined)[] = new Array(items.length);
  for (const entry of result.items) {
    const index = order[entry.item - 1];
    const item = index === undefined ? undefined : items[index];
    if (item && isMarkupOf(entry.marked, item.text)) {
      labels[index as number] = { marked: entry.marked, tags: entry.tags };
    }
  }
  return labels;
}

async function adjudicate(
  items: Item[],
  a: Labelled[],
  b: Labelled[]
): Promise<(Labelled | undefined)[]> {
  const prompt = `You are the final judge for training labels of a task-parsing model. Do not run any commands; answer only with the JSON object.

${spec}

## Reference examples (correct)

${EXAMPLES}

## Your job

Two annotators labelled each item below independently and disagreed. For each item, decide the correct labelling under the spec. You may pick A, pick B, or write your own; judge every span boundary and every tag carefully. Prefer the reading a careful human would want saved in their task manager.
${RULES}

${itemList(items, (index) => `\n  A: ${a[index]?.marked} → tags ${JSON.stringify(a[index]?.tags)}\n  B: ${b[index]?.marked} → tags ${JSON.stringify(b[index]?.tags)}`)}`;
  const result = await codexJson<{ items: (Labelled & { item: number })[] }>({
    effort: "xhigh",
    model: MODEL,
    prompt,
    schema: LABELS_SCHEMA,
  });
  const labels: (Labelled | undefined)[] = new Array(items.length);
  for (const entry of result.items) {
    const item = items[entry.item - 1];
    if (item && isMarkupOf(entry.marked, item.text)) {
      labels[entry.item - 1] = { marked: entry.marked, tags: entry.tags };
    }
  }
  return labels;
}

async function label(file: string) {
  const { output, slots } = JSON.parse(
    await readFile(rawDir + file, "utf8")
  ) as RawBatch;
  const items: Item[] = output.flatMap((draft) => {
    const slot = slots[draft.slot - 1];
    const text = draft.marked.trim();
    return slot && text && !text.includes("[") && !text.includes("]")
      ? [{ tagList: slot.tags, text }]
      : [];
  });
  if (items.length === 0) {
    await writeFile(outDir + file, JSON.stringify({ items: [] }));
    return;
  }
  const forward = items.map((_, index) => index);
  const [a, b] = await Promise.all([
    labelOnce(items, forward),
    labelOnce(items, [...forward].reverse()),
  ]);
  const final: (Labelled & { agreement: string; tagList: string[] })[] = [];
  const disputed: number[] = [];
  for (const [index, item] of items.entries()) {
    const first = a[index];
    const second = b[index];
    if (first && second && meaning(first) === meaning(second)) {
      final.push({ ...first, agreement: "both", tagList: item.tagList });
    } else if (first && second) {
      disputed.push(index);
    }
  }
  if (disputed.length > 0) {
    const judged = await adjudicate(
      disputed.map((index) => items[index] as Item),
      disputed.map((index) => a[index] as Labelled),
      disputed.map((index) => b[index] as Labelled)
    );
    for (const [position, index] of disputed.entries()) {
      const verdict = judged[position];
      if (verdict) {
        final.push({
          ...verdict,
          agreement: "judged",
          tagList: (items[index] as Item).tagList,
        });
      }
    }
  }
  await writeFile(
    outDir + file,
    JSON.stringify({
      disputed: disputed.length,
      items: final,
      requested: items.length,
    })
  );
}

// Follow the writer: keep picking up new raw batches until it's done and
// nothing is left (the writer writes data/raw/<name>.done when finished).
const failed = new Set<string>();
while (true) {
  const writerDone = existsSync(`${ROOT}data/raw/${name}.done`);
  const files = existsSync(rawDir) ? await jsonFiles(rawDir) : [];
  const todo = files.filter(
    (file) => !(existsSync(outDir + file) || failed.has(file))
  );
  if (todo.length === 0) {
    if (writerDone) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 20_000));
    continue;
  }
  const started = Date.now();
  await pool(
    "label",
    todo.map((file) => () => label(file)),
    Number(concurrencyArg),
    (index, result) => {
      if (result instanceof Error) {
        failed.add(todo[index] ?? "");
      }
    }
  );
  const total = (await readdir(outDir)).length;
  console.log(
    `labelled ${todo.length} batches in ${((Date.now() - started) / 60_000).toFixed(1)} min (${total} total)`
  );
}
console.log("label done");
