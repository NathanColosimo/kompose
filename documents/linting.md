# Linting

`bun lint` lints with Ultracite's core, React, and TanStack Oxlint presets, and
`bun fmt` formats with its Oxfmt preset. `oxlint.config.ts` and
`oxfmt.config.ts` are the source of truth for rules, exclusions, and scoped
exceptions. Both tools come with Bun, so a Bun upgrade can change what they
report. Bun reads Oxlint's config, so moving to Oxlint itself takes the
`oxlint` and `oxfmt` packages and a change of import in those two files.

## Commands

- `bun lint --max-warnings 0` checks lint and `bun fmt --check` checks formatting, matching CI.
- `bun run fix` applies safe autofixes, then formats.
- `bun lint --explain <rule>` prints a rule's documentation and options.

## Important configuration choices

- **Turn a rule off only when it is wrong for this code,** or a matter of
  taste, and say why beside it. Code that breaks a useful rule is code to fix.
  The end of `oxlint.config.ts` lists the rules that are off for good. Only
  the desktop app has some it doesn't follow yet.
- **`unicorn/no-array-sort` must stay off in the phone app and the packages.**
  It asks for `toSorted`, which closes the phone app. Our own ban on
  `toSorted` is in the same file. `toReversed` is safe.
- **Related Effect classes:** keep cohesive error and service declarations
  together. Six exact modules are exempt from `max-classes-per-file`; the rule
  stays enabled elsewhere.
- **Instance contracts:** required instance overrides use TypeScript's
  `override` modifier and `ignoreOverrideMethods`.
- **Effect and React's `use`:** `rules-of-hooks` takes `Service.use(...)` for
  a hook, so it is off in `packages/api`.
- **Type-aware rules** (`no-floating-promises` and others) need `typeAware`.
  They take lint from 0.2 s to 1.3 s, and need the packages installed: a type
  that can't be found counts as `any`.
- **CSS isn't linted.** `bun lint` reads only JavaScript and TypeScript.
- **Markdown:** `oxfmt.config.ts` skips it. The formatter pads every table
  column to its widest cell, so one edit would rewrite the whole table.
- **Imports:** Ultracite puts a blank line between groups of imports. We turn
  that off, because it would change over 500 files.
- **Desktop:** `apps/electron/src/main.ts` has its exception in the config. An
  inline comment would change the desktop fingerprint and ship a release.
- **Editors:** Bun has no language server for either tool, so
  `.vscode/settings.json` turns format on save off. Otherwise VS Code would
  use its own formatter. The Oxc extension reads the same two config files,
  but needs the `oxlint` and `oxfmt` packages.
- **Type imports:** type-only names go in their own `import type` statement;
  `bun run fix` rewrites them.

## Routine fixes

Tailwind class sorting follows v4 ordering and is handled by `bun fmt`.
Regexes use Unicode flags and named captures; use noncapturing groups when the
captured value is unnecessary. Preserve capture indices, backreferences, and
replacement callbacks when changing existing patterns.

Keep exceptions narrow and document their reason. Review preset changes when
upgrading the tools, then run lint, type checks, tests, and the affected builds.
