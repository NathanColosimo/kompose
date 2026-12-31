# Linting

Biome lints with Ultracite's core, React, and TanStack presets, and `bun fmt`
formats with Ultracite's Oxfmt preset. `biome.json` and `oxfmt.config.ts` are
the source of truth for rules, exclusions, and scoped exceptions.
Versions live in the root `package.json`; upgrade Biome and Ultracite together.

## Commands

- `bunx biome ci .` checks lint and `bun fmt --check` checks formatting, matching CI.
- `bun run fix` applies safe autofixes, then formats.

## Important configuration choices

- **Mutation option order matters for type inference.** When upgrading
  Ultracite, check that its core preset still disables `useSortedKeys`.
- **Related Effect classes:** keep cohesive error and service declarations
  together. Six exact modules are exempt from `noExcessiveClassesPerFile`;
  the rule stays enabled elsewhere. The module list lives in `biome.json`.
- **Instance contracts:** required instance overrides use TypeScript's
  `override` modifier and `ignoreOverrideMethods`.
- **Native labels:** native tab labels are not HTML form labels. The native
  override removes Ultracite's custom `Label` mapping while keeping
  `noLabelWithoutControl` enabled. Web form labels must target their controls.
- **Native CSS:** the scoped duplicate-selector suppression in
  `apps/native/global.css` preserves separate Uniwind platform media blocks.
  Global CSS also permits duplicate custom properties for theme definitions.
- **Training code:** only `packages/task-parser/training/**` permits bitwise
  operations, awaits in loops, and higher cognitive complexity. Elsewhere,
  cognitive complexity remains a warning and the other checks retain their defaults.

- **Markdown:** `oxfmt.config.ts` skips it. The formatter pads every table
  column to its widest cell, so one edit would rewrite the whole table.
- **Imports:** Ultracite puts a blank line between groups of imports. We turn
  that off, because it would change over 500 files.
- **Editors:** `bun fmt` has no editor extension, so `.vscode/settings.json`
  turns format on save off. Otherwise VS Code would use its own formatter.
- **Agent skills:** `.claude/skills/*` are symlinks into `.agents/`, which is
  excluded. Biome follows the symlinks, so `.claude` is excluded too.
- **Type imports:** type-only names go in their own `import type` statement
  (Ultracite's `separatedType` style); `bun run fix` rewrites them.

## Routine fixes

Tailwind class sorting follows v4 ordering and is handled by `bun fmt`.
Regexes use Unicode flags and named captures; use noncapturing groups when the
captured value is unnecessary. Preserve capture indices, backreferences, and
replacement callbacks when changing existing patterns.

Keep exceptions narrow and document their reason. Review preset changes when
upgrading the tools, then run lint, type checks, tests, and the affected builds.
