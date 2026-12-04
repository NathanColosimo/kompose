/**
 * Scores a Python model's predictions (model/predict.py) the way
 * gen/evaluate.ts scores an exported model: same resolution, same tag rule.
 * Usage: bun gen/score-spans.ts <predictions.jsonl> [handwritten|holidays|test|both]
 */
import { parsedTask } from "../../src/parser";
import type { Span } from "../../src/spans";
import { readJsonl } from "./common";
import { loadCases, score } from "./evaluate";

interface Prediction {
  spans: Span[];
  tagLogits: number[];
  tags: string[];
  text: string;
}

const [file = "", which = "both"] = process.argv.slice(2);
const predictions = new Map(
  (await readJsonl<Prediction>(file)).map((row) => [
    `${row.text}\u0000${row.tags.join("\u0000")}`,
    row,
  ])
);
let missing = 0;
const parse = ((text, { now, tags = [] } = {}) => {
  const names = tags.map((tag) => tag.name);
  const row =
    predictions.get(`${text}\u0000${names.join("\u0000")}`) ??
    [...predictions.values()].find(
      (candidate) =>
        candidate.text === text &&
        names.join("\u0000").startsWith(candidate.tags.join("\u0000"))
    );
  if (!row) {
    missing += 1;
  }
  return parsedTask(
    text,
    // biome-ignore lint/style/noNonNullAssertion: score() always passes now.
    now!,
    row?.spans ?? [],
    tags.slice(0, row?.tags.length ?? 0),
    row?.tagLogits ?? []
  );
}) as Parameters<typeof score>[0];

const summary: Record<string, number> = {};
for (const [name, cases] of Object.entries(await loadCases(which))) {
  const { all, usable } = score(parse, cases);
  const pct = (n: number) => Number(((100 * n) / cases.length).toFixed(1));
  summary[`${name} all`] = pct(all);
  if (!name.includes(":")) {
    summary[`${name} usable`] = pct(usable);
  }
}
console.log(JSON.stringify(summary));
if (missing > 0) {
  console.log(`${missing} cases had no prediction`);
}
