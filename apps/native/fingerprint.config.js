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
