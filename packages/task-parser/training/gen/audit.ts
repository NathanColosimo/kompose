/**
 * Finds and fixes noisy training labels: where a trained teacher's reading of
 * a training row disagrees with its label, gpt-6.2-sol sees both (blind, in a
 * random order) and decides under the current SPEC.md.
 * Usage: bun gen/audit.ts <teacher rows> [concurrency] [limit]
 *   <teacher rows>: model/pseudo.py's output over the training files, run
 *   with --min-confidence 0.
 * Appends to data/overrides-v3.jsonl ({id, text, spans, tags, tagList}),
 * which model/train.py applies after the other overrides when REVISED=1.
 * Resumable.
 */
import { existsSync } from "node:fs";
import { appendFile, readFile } from "node:fs/promises";
import type { Span } from "../../src/spans";
import { parseMarkup, toMarkup } from "../../src/spans";
import { codexJson, pool } from "./codex";
import {
  chunks,
  isMarkupOf,
  LABELS_SCHEMA,
  ROOT,
  readJsonl,
  rng,
  shuffled,
} from "./common";
import { EXAMPLES } from "./examples";
import { spanMeaning, tidy } from "./validate";

const [teacherFile = "", concurrencyArg = "16", limitArg = "1000000"] =
  process.argv.slice(2);
// The training files train-run.sh reads, plus the second generation's.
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
  "g2a",
  "g2b",
  "g3",
  "g3b",
];
const OUT = `${ROOT}data/overrides-v3.jsonl`;
const SPACE = /\s/u;
const spec = await readFile(`${ROOT}SPEC.md`, "utf8");

interface Row {
  codepoints?: boolean;
  confidence?: number;
  id: string;
  spans: Span[];
  tagList: string[];
  tags: string[];
  text: string;
}

/** The row's spans without L (the teacher leaves links to the regex), in
 * UTF-16 offsets, trimmed of whitespace and in order. */
function spansOf({ codepoints, spans, text }: Row): Span[] {
  const units = [0];
  for (const char of text) {
    units.push((units.at(-1) as number) + char.length);
  }
  return spans
    .filter((span) => span.label !== "L")
    .flatMap((span) => {
      let start = codepoints ? (units[span.start] as number) : span.start;
      let end = codepoints ? (units[span.end] as number) : span.end;
      while (start < end && SPACE.test(text[start] as string)) {
        start += 1;
      }
      while (end > start && SPACE.test(text[end - 1] as string)) {
        end -= 1;
      }
      return start < end
        ? [{ end, label: span.label, start, text: text.slice(start, end) }]
        : [];
    })
    .sort((a, b) => a.start - b.start);
}

// The labels training sees: each file's rows with the reviewed relabels.
const overrides = new Map<string, Row>();
for (const name of ["overrides", "overrides-v2"]) {
  for (const row of await readJsonl<Row>(`${ROOT}data/${name}.jsonl`)) {
    overrides.set(row.text, row);
  }
}
const gold = new Map<string, Row>();
for (const file of FILES) {
  for (const row of await readJsonl<Row>(
    `${ROOT}data/clean/${file}.final.jsonl`
  )) {
    if (!gold.has(row.text)) {
      gold.set(row.text, { ...row, ...(overrides.get(row.text) ?? {}) });
    }
  }
}

const done = new Set(
  existsSync(OUT) ? (await readJsonl<Row>(OUT)).map((row) => row.text) : []
);
interface Candidate {
  gold: Row;
  goldMarked: string;
  teacher: Row;
  teacherMarked: string;
}
const candidates: Candidate[] = [];
let compared = 0;
for (const teacher of await readJsonl<Row>(teacherFile)) {
  const row = gold.get(teacher.text);
  if (!row || done.has(row.text)) {
    continue;
  }
  compared += 1;
  const goldSpans = spansOf(row);
  const teacherSpans = spansOf(teacher);
  if (
    spanMeaning(goldSpans, row.text, row.tags) !==
    spanMeaning(teacherSpans, row.text, teacher.tags)
  ) {
    candidates.push({
      gold: row,
      goldMarked: toMarkup(row.text, goldSpans),
      teacher,
      teacherMarked: toMarkup(row.text, teacherSpans),
    });
  }
}
// Most confident disagreements first: the likeliest label noise.
candidates.sort(
  (a, b) => (b.teacher.confidence ?? 0) - (a.teacher.confidence ?? 0)
);
const todo = candidates.slice(0, Number(limitArg));
console.log(
  `${candidates.length} of ${compared} rows disagree with the teacher; auditing ${todo.length}`
);

const random = rng(7);

async function audit(batch: Candidate[]) {
  const options = batch.map((candidate) => {
    const goldFirst = random() < 0.5;
    const labelled = {
      marked: candidate.goldMarked,
      tags: candidate.gold.tags,
    };
    const taught = {
      marked: candidate.teacherMarked,
      tags: candidate.teacher.tags,
    };
    return goldFirst ? [labelled, taught] : [taught, labelled];
  });
  const prompt = `You are the final judge for training labels of a task-parsing model. Do not run any commands; answer only with the JSON object.

${spec}

## Reference examples (correct)

${EXAMPLES}

## Your job

Each item below has two candidate labellings, A and B, that disagree. Either may be right, or neither. For each item, decide the correct labelling under the spec: pick A, pick B, or write your own. Judge every span boundary and every tag carefully. Prefer the reading a careful human would want saved in their task manager.
- Your markup's plain text must equal the item's text exactly, character for character. Only insert [X: and ].
- Every word about the task itself is inside T or D. Every hashtag and @context is G. Links need no label.
- Tags only from that item's list, spelled exactly, and only when the spec's rules justify them.
Return one entry per item with "item" set to its number.

${batch
  .map(
    (candidate, index) =>
      `Item ${index + 1}\n  tags list: ${JSON.stringify(candidate.gold.tagList)}\n  text: ${JSON.stringify(candidate.gold.text)}\n  A: ${options[index]?.[0]?.marked} → tags ${JSON.stringify(options[index]?.[0]?.tags)}\n  B: ${options[index]?.[1]?.marked} → tags ${JSON.stringify(options[index]?.[1]?.tags)}`
  )
  .join("\n\n")}`;
  const result = await codexJson<{
    items: { item: number; marked: string; tags: string[] }[];
  }>({ effort: "high", model: "gpt-6.2-sol", prompt, schema: LABELS_SCHEMA });
  const lines: string[] = [];
  for (const entry of result.items) {
    const row = batch[entry.item - 1]?.gold;
    if (!(row && isMarkupOf(entry.marked, row.text))) {
      continue;
    }
    const { spans, text } = parseMarkup(entry.marked);
    const list = new Map(row.tagList.map((tag) => [tag.toLowerCase(), tag]));
    // Keep the row's own links: the teacher and the judge may leave them out.
    const links = row.spans.filter((span) => span.label === "L");
    const labelled = spans
      .map((span) => tidy(span, text))
      .filter(
        (span) =>
          span.text.length > 0 &&
          span.label !== "L" &&
          !links.some((link) => span.start < link.end && link.start < span.end)
      );
    lines.push(
      JSON.stringify({
        id: row.id,
        spans: [...labelled, ...links].sort((a, b) => a.start - b.start),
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

await pool(
  "audit",
  chunks(shuffled(rng(3), todo), 20).map((batch) => () => audit(batch)),
  Number(concurrencyArg)
);
console.log("audit done");
