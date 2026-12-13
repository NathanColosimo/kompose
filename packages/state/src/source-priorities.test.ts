import { expect, test } from "bun:test";
import { sourceScopes } from "./source-priorities";

test("a group with opposite orders is mixed and keeps the individual choices", () => {
  const scopes = sourceScopes([
    { metric: "fat_g", sources: ["cronometer", "apple-health"] },
    { metric: "protein_g", sources: ["apple-health", "cronometer"] },
  ]);
  expect(scopes.map(({ title, summary }) => [title, summary])).toEqual([
    ["All nutrition (2)", "Mixed priorities"],
    ["Fat", "Cronometer → Apple Health · Default"],
    ["Protein", "Apple Health → Cronometer"],
  ]);
});

test("partial rankings agree when they can be read from one order", () => {
  const scopes = sourceScopes([
    { metric: "protein_g", sources: ["apple-health", "cronometer"] },
    { metric: "fat_g", sources: ["cronometer", "whoop"] },
    { metric: "steps", sources: ["apple-health", "whoop"] },
  ]);
  expect(scopes[0]?.current).toEqual(["apple-health", "cronometer", "whoop"]);
  expect(scopes[1]?.metrics).toEqual(["protein_g", "fat_g"]);
  expect(scopes.at(-1)?.title).toBe("Steps");
});
