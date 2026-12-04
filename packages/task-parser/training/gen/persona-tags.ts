/**
 * A tag list that fits each persona, so writers usually get tags that their
 * tasks can match (random lists from gen/seeds.ts rarely do).
 * Usage: bun gen/persona-tags.ts [train|test]
 * Writes data/seeds/persona-tags[-test].json: {persona description: tags}.
 */
import { writeFile } from "node:fs/promises";
import { codexJson, pool } from "./codex";
import { chunks, itemsSchema, ROOT, readSeeds } from "./common";

const split = (process.argv[2] ?? "train") as "test" | "train";
const { personas } = await readSeeds(split);
const out: Record<string, string[]> = {};
await pool(
  "persona-tags",
  chunks(personas, 25).map((batch) => async () => {
    const result = await codexJson<{
      items: { item: number; tags: string[] }[];
    }>({
      effort: "medium",
      model: "gpt-6.2-sol",
      prompt: `Do not run commands. Answer only with the JSON object.

For each person below, write the complete list of tags they would have set up in their personal task manager: 2 to 15 tags (most have 4-9), named the way this person would actually name them (their casing, emoji, abbreviations, language). Cover the main areas of their life and work that their tasks fall into, plus maybe a context, priority or project tag or two. Some tags should overlap in meaning or be easy to confuse, as real lists are.

${batch.map((persona, index) => `Item ${index + 1}: ${persona.description} ${persona.writingHabits}`).join("\n")}`,
      schema: itemsSchema({
        tags: { items: { type: "string" }, type: "array" },
      }),
    });
    for (const { item, tags } of result.items) {
      const persona = batch[item - 1];
      const clean = [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))];
      if (persona && clean.length >= 2) {
        out[persona.description] = clean;
      }
    }
  }),
  8
);
await writeFile(
  `${ROOT}data/seeds/persona-tags${split === "test" ? "-test" : ""}.json`,
  JSON.stringify(out, null, 1)
);
console.log(
  `${Object.keys(out).length} of ${personas.length} personas have a tag list`
);
