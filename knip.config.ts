import type { KnipConfig } from "knip";

const config: KnipConfig = {
  ignore: [".agents/**"],
  // Every package is imported only inside this repo, so an export of a package
  // entry file that nothing imports is unused too.
  includeEntryExports: true,
  ignoreIssues: {
    // @expo/fingerprint loads this file's export by file name.
    "apps/native/fingerprint.config.js": ["exports"],
    // @bacons/apple-targets loads each target's config the same way.
    "apps/native/targets/*/expo-target.config.js": ["exports"],
    // Nitro finds each handler and plugin by its path.
    "apps/web/server/**": ["exports"],
    // Schemas, and the contract pieces built from them, stay exported for
    // later use even when nothing outside their file imports them yet.
    "packages/api/src/realtime/events.ts": ["exports"],
    "packages/api/src/routers/*/contract.ts": ["exports"],
    "packages/api/src/services/link-parser/providers/substack.ts": ["exports"],
    "packages/db/src/schema/*.ts": ["exports", "types"],
    // Written by scripts/build-kernel.ts, which records the hash of the
    // kernel.c it compiled.
    "packages/task-parser/src/model/kernel-wasm.ts": ["exports"],
    // The scripts in training/gen import from these two, and knip does not
    // read that folder.
    "packages/task-parser/src/parser.ts": ["exports"],
    "packages/task-parser/src/spans.ts": ["exports"],
    "packages/whoop/src/schema.ts": ["exports"],
  },
  ignoreBinaries: ["portless", "jq", "uvx"],
  workspaces: {
    // electron-vite builds the preload as its own bundle, which main.ts loads by path.
    "apps/electron": {
      entry: ["src/main.ts", "src/preload.ts"],
    },
    // @expo/fingerprint reads fingerprint.config.js by name. It comes with
    // expo, and the file only imports it for a JSDoc type.
    // @bacons/apple-targets reads each target's config by name.
    "apps/native": {
      entry: ["fingerprint.config.js", "targets/*/expo-target.config.js"],
      ignoreDependencies: ["@expo/fingerprint"],
    },
    "apps/web": {
      entry: ["server/{plugins,routes}/**/*.ts"],
      ignore: ["src/components/ui/**"],
    },
    "packages/google-cal": {
      ignore: ["src/api-client/**"],
    },
    // build-kernel.ts is run by hand to regenerate src/model/kernel-wasm.ts.
    "packages/task-parser": {
      entry: ["scripts/build-kernel.ts"],
      ignore: ["training/**"],
    },
  },
};

export default config;
