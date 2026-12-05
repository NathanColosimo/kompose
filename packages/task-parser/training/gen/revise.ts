/**
 * Brings older labels up to the current SPEC.md: gpt-6.2-sol revises the
 * rows of the first-generation data that leave content words unlabelled
 * (what "Keeping what matters" changed), with the old labels as a draft.
 * Usage: bun gen/revise.ts [concurrency]
 * Appends to data/overrides-v2.jsonl ({id, text, spans, tags, tagList}),
 * which model/train.py applies after data/overrides.jsonl. Resumable.
 */
import { existsSync } from "node:fs";
import { appendFile, readFile } from "node:fs/promises";
import type { Span } from "../../src/spans";
import { parseMarkup, toMarkup } from "../../src/spans";
import { codexJson, pool } from "./codex";
import { chunks, isMarkupOf, LABELS_SCHEMA, ROOT, readJsonl } from "./common";
import { EXAMPLES } from "./examples";
import { tidy } from "./validate";

const [concurrencyArg = "12"] = process.argv.slice(2);
const FILES = [
  "train-merged",
  "train2-merged",
  "train3-merged",
  "train4",
  "train5",
  "train6",
  "train7",
  "pilot2",
  "solw1",
];
const OUT = `${ROOT}data/overrides-v2.jsonl`;
const spec = await readFile(`${ROOT}SPEC.md`, "utf8");

interface Row {
  id: string;
  spans: Span[];
  tagList: string[];
  tags: string[];
  text: string;
}

/** Words that may go unlabelled under any version of the spec. */
const DROPPABLE = new Set(
  "a an the and or but so to for of on at in by with from due before after until till about around also then just maybe probably when if is it i me my we our you your this that next please pls thx thanks ok okay hey um uh like starting every each remind need have got gotta should must don't dont forget make sure todo add task can could would i'm im want wanna oh well actually basically really yeah".split(
    " "
  )
);
const WORD = /[\p{L}\p{N}]+(?:'[\p{L}]+)?/gu;
const NUMBER = /^\d+$/u;

/** Content words outside every non-F span: what the old labels dropped. */
function droppedWords({ spans, text }: Row) {
  const covered = new Array(text.length).fill(false);
  for (const span of spans) {
    if (span.label !== "F") {
      covered.fill(true, span.start, span.end);
    }
  }
  // Offsets are UTF-16, so walk code units, not code points.
  let outside = "";
  for (let index = 0; index < text.length; index += 1) {
    outside += covered[index] ? " " : text[index];
  }
  return (outside.match(WORD) ?? []).filter(
    (word) => !(DROPPABLE.has(word.toLowerCase()) || NUMBER.test(word))
  );
}

const overrides = new Map(
  (await readJsonl<Row>(`${ROOT}data/overrides.jsonl`)).map((row) => [
    row.text,
    row,
  ])
);
const done = new Set((await readJsonl<Row>(OUT)).map((row) => row.text));
const seen = new Set<string>();
const todo: Row[] = [];
for (const file of FILES) {
  for (const row of await readJsonl<Row>(
    `${ROOT}data/clean/${file}.final.jsonl`
  )) {
    const current = { ...row, ...(overrides.get(row.text) ?? {}) };
    if (seen.has(row.text) || done.has(row.text)) {
      continue;
    }
    seen.add(row.text);
    if (droppedWords(current).length >= 2) {
      todo.push(current);
    }
  }
}
console.log(`${todo.length} rows to revise (${done.size} already done)`);

async function revise(batch: Row[]) {
  const prompt = `You update training labels of a task-parsing model to the current version of its spec. Do not run any commands; answer only with the JSON object.

${spec}

## Reference examples (correct)

${EXAMPLES}

## Your job

Each item was labelled under an OLDER version of this spec, which dropped more words (left them unlabelled or as F). Relabel each item so it follows the CURRENT spec exactly, especially "Keeping what matters": conditions, identifiers, recipients, headings and other information-bearing words belong in T or D; only cue words, connectors, filler, vague times and replaced self-corrections stay unlabelled. Also fix any other span or tag that is wrong under the current spec. Keep everything that was already right.
- Your markup's plain text must equal the item's text exactly, character for character. Only insert [X: and ].
- Tags only from that item's list, spelled exactly, and only when the spec's rules justify them.
Return one entry per item with "item" set to its number.

${batch
  .map(
    (row, index) =>
      `Item ${index + 1}\n  tags list: ${JSON.stringify(row.tagList)}\n  old labels: ${toMarkup(
        row.text,
        [...row.spans].sort((a, b) => a.start - b.start)
      )} → tags ${JSON.stringify(row.tags)}`
  )
  .join("\n\n")}`;
  const result = await codexJson<{
    items: { item: number; marked: string; tags: string[] }[];
  }>({ effort: "high", model: "gpt-6.2-sol", prompt, schema: LABELS_SCHEMA });
  const lines: string[] = [];
  for (const entry of result.items) {
    const row = batch[entry.item - 1];
    if (!(row && isMarkupOf(entry.marked, row.text))) {
      continue;
    }
    const { spans, text } = parseMarkup(entry.marked);
    const list = new Map(row.tagList.map((tag) => [tag.toLowerCase(), tag]));
    lines.push(
      JSON.stringify({
        id: row.id,
        spans: spans
          .map((span) => tidy(span, text))
          .filter((span) => span.text.length > 0),
        tagList: row.tagList,
        tags: [
          ...new Set(
            entry.tags.flatMap((tag) => list.get(tag.toLowerCase()) ?? [])
          ),
        ],
        text,
      })
    );
  }
  if (lines.length > 0) {
    await appendFile(OUT, `${lines.join("\n")}\n`);
  }
}

if (!existsSync(OUT)) {
  await appendFile(OUT, "");
}
await pool(
  "revise",
  chunks(todo, 20).map((batch) => () => revise(batch)),
  Number(concurrencyArg)
);
console.log("revise done");
