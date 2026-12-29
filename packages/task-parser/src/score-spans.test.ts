import { expect, test } from "bun:test";
import { devNull } from "node:os";
import { spawnSync } from "bun";

test("a missing prediction fails checkpoint scoring before it prints a score", () => {
  const { exitCode, stdout, stderr } = spawnSync([
    process.execPath,
    `${import.meta.dir}/../training/gen/score-spans.ts`,
    devNull,
    "holidays",
  ]);
  expect(exitCode).toBe(1);
  expect(stderr.toString()).toContain("Missing prediction");
  expect(stdout.toString()).toBe("");
});
