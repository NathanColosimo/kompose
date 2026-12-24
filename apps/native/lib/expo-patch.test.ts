import { expect, test } from "bun:test";
import { file, resolveSync } from "bun";

// Bun only warns when an update of Expo leaves our patch behind. Without it a
// connection that died in silence keeps the app out for minutes.
test("Expo's fetch has the function that patches/ adds", async () => {
  const expo = resolveSync("expo/package.json", import.meta.dir);
  const source = file(
    expo.replace("package.json", "ios/Expo/Fetch/ExpoFetchModule.swift")
  );
  expect(await source.text()).toContain('AsyncFunction("renewConnections")');
});
