const { patchedDependencies = {} } = require("../../package.json");

/**
 * The iOS fingerprint (runtimeVersion) decides between an OTA update and a
 * new App Store binary (documents/ci-cd.md). These are the default
 * "balanced" preset's skips plus PackageJsonScriptsAll: no package.json
 * script runs in an EAS build, so editing one shouldn't ship a binary.
 * A file that fails to load is silently ignored; check the change with
 * `npx expo-updates fingerprint:generate --platform ios`.
 * The task parser kernel's C is shared with the web, outside the local module
 * that compiles it (modules/task-parser-kernel/ios/kernel.c includes it).
 * The widget extension's Swift (targets/) is compiled into the binary by
 * @bacons/apple-targets, which only tells the fingerprint about each
 * target's config file.
 * A package counts by its package.json alone, and Bun keeps patches in the
 * repo's root, where the fingerprint doesn't look. Without them here, a patch
 * to native code would go out over the air, without that code.
 * @type {import('@expo/fingerprint').Config}
 */
module.exports = {
  extraSources: [
    {
      filePath: "../../packages/task-parser/src/model/kernel.c",
      reasons: ["taskParserKernel"],
      type: "file",
    },
    { filePath: "targets", reasons: ["appleTargets"], type: "dir" },
    // A patch the iPhone app doesn't need lives with the app it's for, in
    // apps/web/patches/ or apps/native/android-patches/, not in the root.
    ...Object.values(patchedDependencies)
      .filter((patch) => patch.startsWith("patches/"))
      .map((patch) => ({
        filePath: `../../${patch}`,
        reasons: ["patchedDependencies"],
        type: "file",
      })),
  ],
  sourceSkips: [
    "AutolinkingConfigPaths",
    "EasJson",
    "Easignore",
    "ExpoConfigRuntimeVersionIfString",
    "ExpoConfigVersions",
    "PackageJsonScriptsAll",
  ],
};
