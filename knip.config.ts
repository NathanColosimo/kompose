import type { KnipConfig } from "knip";

const config: KnipConfig = {
  ignore: [".agents/**"],
  // Every package is imported only inside this repo, so an export of a package
  // entry file that nothing imports is unused too.
  includeEntryExports: true,
  ignoreIssues: {
    // @expo/fingerprint loads this file's export by file name.
    "apps/native/fingerprint.config.js": ["exports"],
    // Schemas, and the contract pieces built from them, stay exported for
    // later use even when nothing outside their file imports them yet.
    "packages/api/src/lib/temporal-codecs.ts": ["exports"],
    "packages/api/src/realtime/events.ts": ["exports"],
    "packages/api/src/routers/*/contract.ts": ["exports"],
    "packages/api/src/services/link-parser/providers/substack.ts": ["exports"],
    "packages/db/src/schema/*.ts": ["exports", "types"],
    "packages/whoop/src/schema.ts": ["exports"],
  },
  ignoreBinaries: ["portless", "jq", "uvx"],
  workspaces: {
    // electron-vite builds the preload as its own bundle, which main.ts loads by path.
    "apps/electron": {
      entry: ["src/main.ts", "src/preload.ts"],
    },
    // @expo/fingerprint reads this file by name. It comes with expo, and the
    // file only imports it for a JSDoc type.
    "apps/native": {
      entry: ["fingerprint.config.js"],
      ignoreDependencies: ["@expo/fingerprint"],
      ignore: ["components/ui/**"],
    },
    "apps/web": {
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
