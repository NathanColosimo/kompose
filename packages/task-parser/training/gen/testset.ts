/** Rebuild an evaluation set from archived labels and independent field checks. */
import { existsSync } from "node:fs";
import { Temporal } from "temporal-polyfill";
import { resolveFields } from "../../src/fields";
import { parseMarkup } from "../../src/spans";
import {
  dateMismatches,
  plainFields,
  ROOT,
  readJsonl,
  writeJsonl,
} from "./common";

const [set, ...extra] = process.argv.slice(2);
if ((set !== "test1r" && set !== "test2") || extra.length) {
  throw new Error("Usage: bun gen/testset.ts test1r|test2");
}
const dir = `${ROOT}data/${set}/`;

interface Gold {
  id: string;
  marked: string;
  now: string;
  tags: string[];
}

const checked = new Map(
  (
    await readJsonl<{ id: string; independent: Record<string, unknown> }>(
      `${dir}fields.jsonl`
    )
  ).map((row) => [row.id, row.independent])
);
const rows: object[] = [];
const disputes: object[] = [];
// Disputes reviewed and settled in the resolvers' favour (data/<set>/accepted.jsonl).
const acceptedFile = `${dir}accepted.jsonl`;
const accepted = new Set(
  existsSync(acceptedFile)
    ? (await readJsonl<{ id: string }>(acceptedFile)).map((row) => row.id)
    : []
);
for (const row of await readJsonl<Gold>(`${dir}gold.jsonl`)) {
  const independent = checked.get(row.id);
  if (!independent) {
    continue;
  }
  const { spans, text } = parseMarkup(row.marked);
  const resolved = resolveFields({
    now: Temporal.ZonedDateTime.from(row.now),
    spans,
    text,
  });
  const expected = plainFields(resolved, row.tags);
  const mismatches = dateMismatches(independent, expected);
  if (mismatches.length > 0 && !accepted.has(row.id)) {
    disputes.push({ ...row, expected, independent, mismatches });
    continue;
  }
  rows.push({ ...row, fields: expected });
}
await writeJsonl(`${ROOT}testset/${set}.jsonl`, rows);
await writeJsonl(`${dir}disputes.jsonl`, disputes);
console.log(
  `${rows.length} test rows (${disputes.length} left out: resolver and field check disagree)`
);
