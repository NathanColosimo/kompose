/** Score model/predict.py output through the same resolver and metrics as exported weights. */
import { parsedTask } from "../../src/parser";
import type { Span } from "../../src/spans";
import { readJsonl } from "./common";
import { loadCases, reports } from "./evaluate";

interface Prediction {
  spans: Span[];
  tagLogits: number[];
  tags: string[];
  text: string;
}

const [file, which = "both"] = process.argv.slice(2);
if (!file) {
  throw new Error("Usage: bun gen/score-spans.ts <predictions.jsonl> [set]");
}
const predictions = new Map(
  (await readJsonl<Prediction>(file)).map((row) => [
    JSON.stringify([row.text, ...row.tags]),
    row,
  ])
);
let missing = 0;
const parse: Parameters<typeof reports>[0] = (text, { now, tags }) => {
  // Python emits only the tags that fit within the model's token limit.
  const key = [text, ...tags.map((tag) => tag.name)];
  while (key.length) {
    const row = predictions.get(JSON.stringify(key));
    if (row) {
      return parsedTask(
        text,
        now,
        row.spans,
        tags.slice(0, row.tags.length),
        row.tagLogits
      );
    }
    key.pop();
  }
  missing += 1;
  return parsedTask(text, now, [], [], []);
};

const summary: Record<string, number> = {};
for (const { name, all, usable, count } of reports(
  parse,
  await loadCases(which)
)) {
  const pct = (n: number) => Number(((100 * n) / count).toFixed(1));
  summary[`${name} all`] = pct(all);
  if (!name.includes(":")) {
    summary[`${name} usable`] = pct(usable);
  }
}
console.log(JSON.stringify(summary));
if (missing > 0) {
  console.error(`${missing} cases had no prediction`);
}
