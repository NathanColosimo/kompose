import { defineConfig } from "ultracite/bun";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...ultracite.ignorePatterns,
    "**/.agents",
    "**/.claude",
    "**/.cursor",
    "**/.vscode",
    "**/*.md",
    "packages/task-parser/training/testset/parity",
    "packages/google-cal/src/api-client",
    "apps/web/src/components/ui",
    "**/uniwind-types.d.ts",
    "packages/db/src/migrations",
  ],
  sortImports: { ...ultracite.sortImports, newlinesBetween: false },
});
