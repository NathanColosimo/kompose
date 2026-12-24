import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { patchedDependencies } from "../../../package.json";

// After an update Bun only warns that a patch no longer applies, and the build
// goes on without it.
test("each patched package is still at its patch's version", () => {
  const lock = readFileSync(
    new URL("../../../bun.lock", import.meta.url),
    "utf8"
  );
  const leftBehind = Object.keys(patchedDependencies).filter(
    (patched) => !lock.includes(`: ["${patched}", `)
  );
  expect(leftBehind).toEqual([]);
});
