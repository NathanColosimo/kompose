import { expect, test } from "bun:test";
import { sourceCoverage, sourceScopes } from "./source-priorities";

test("a group with opposite orders is mixed and keeps the individual choices", () => {
  const scopes = sourceScopes([
    { metric: "steps", sources: ["cronometer", "apple-health"] },
    { metric: "strain", sources: ["apple-health", "cronometer"] },
  ]);
  expect(scopes.map(({ title, summary }) => [title, summary])).toEqual([
    ["All activity (2)", "Mixed priorities"],
    ["Steps", "Cronometer → Apple Health · Default"],
    ["Strain", "Apple Health → Cronometer"],
  ]);
});

test("partial rankings agree when they can be read from one order", () => {
  const scopes = sourceScopes([
    { metric: "strain", sources: ["apple-health", "cronometer"] },
    { metric: "steps", sources: ["cronometer", "whoop"] },
    { metric: "nutrition_intake", sources: ["apple-health", "whoop"] },
  ]);
  expect(scopes[0]?.current).toEqual(["apple-health", "cronometer", "whoop"]);
  expect(scopes[1]?.metrics).toEqual(["strain", "steps"]);
  expect(scopes.at(-1)?.title).toBe("Nutrition intake");
});

test("intake has one editor even if a source supplies only protein", () => {
  const scopes = sourceScopes([
    {
      metric: "nutrition_intake",
      sources: ["cronometer", "apple-health"],
      partialIntake: { "apple-health": ["protein_g"] },
    },
  ]);
  expect(scopes).toHaveLength(1);
  const intake = scopes[0];
  if (!intake) {
    throw new Error("Missing intake editor");
  }
  expect(intake.title).toBe("Nutrition intake");
  expect(intake.metrics).toEqual(["nutrition_intake"]);
  expect(intake.summary).toBe("Cronometer → Apple Health · Default");
  expect(sourceCoverage(intake, "apple-health")).toBe("Protein only");
  expect(sourceCoverage(intake, "cronometer")).toBeUndefined();
});
