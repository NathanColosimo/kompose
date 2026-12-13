import { expect, test } from "bun:test";
import { sourceCoverage, sourceScopes } from "./source-priorities";

test("a group with opposite orders is mixed and keeps the individual choices", () => {
  const scopes = sourceScopes([
    { metric: "steps", sources: ["cronometer", "apple-health"] },
    { metric: "strain", sources: ["apple-health", "cronometer"] },
  ]);
  expect(scopes.map(({ title, summary }) => [title, summary])).toEqual([
    ["Activity", "Mixed priorities"],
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
  expect(scopes.at(-1)?.title).toBe("Nutrition");
});

test("nutrition has one editor even if a source supplies only protein", () => {
  const scopes = sourceScopes([
    {
      metric: "nutrition_intake",
      sources: ["cronometer", "apple-health"],
      partialCoverage: { "apple-health": ["protein_g"] },
    },
  ]);
  expect(scopes).toHaveLength(1);
  const intake = scopes[0];
  if (!intake) {
    throw new Error("Missing intake editor");
  }
  expect(intake.title).toBe("Nutrition");
  expect(intake.metrics).toEqual(["nutrition_intake"]);
  expect(intake.summary).toBe("Cronometer → Apple Health · Default");
  expect(sourceCoverage(intake, "apple-health")).toBe("Protein only");
  expect(sourceCoverage(intake, "cronometer")).toBeUndefined();
});

test("nutrition includes targets and shows when a diary lacks them", () => {
  const [scope] = sourceScopes([
    {
      metric: "nutrition_intake",
      sources: ["apple-health", "cronometer"],
      partialCoverage: {
        "apple-health": [
          "energy_eaten_kcal",
          "protein_g",
          "carbohydrates_g",
          "fat_g",
        ],
      },
    },
  ]);
  if (!scope) {
    throw new Error("Missing nutrition editor");
  }
  expect(scope.description).toContain("targets");
  expect(sourceCoverage(scope, "apple-health")).toBe("Intake without targets");
});

test("sleep duration and score have one order, recovery can be set separately", () => {
  const scopes = sourceScopes([
    {
      metric: "sleep",
      sources: ["whoop", "apple-health"],
      partialCoverage: { "apple-health": ["sleep_duration_min"] },
    },
    { metric: "recovery_score", sources: ["apple-health", "whoop"] },
  ]);
  expect(scopes.map((scope) => scope.title)).toEqual([
    "Sleep and recovery",
    "Sleep",
    "Recovery",
  ]);
  expect(scopes[0]?.summary).toBe("Mixed priorities");
  const sleep = scopes[1];
  if (!sleep) {
    throw new Error("Missing sleep editor");
  }
  expect(sourceCoverage(sleep, "apple-health")).toBe("Sleep duration only");
});
