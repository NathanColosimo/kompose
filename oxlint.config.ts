import { defineConfig } from "ultracite/bun";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";
import tanstack from "ultracite/oxlint/tanstack";

const lucideIndex =
  'The index makes Metro bundle every icon, used or not. Use `import Check from "lucide-react-native/icons/check"`.';

const bannedSyntax = [
  {
    message: "Use a union of strings, or an `as const` object.",
    selector: "TSEnumDeclaration",
  },
  {
    // A regex with `g` or `y` keeps its place between calls, so it may stay.
    message: "Move the regex out of the function, so it is built once.",
    selector: ":function Literal[regex]:not([regex.flags=/[gy]/])",
  },
];

export default defineConfig({
  env: core.env,
  extends: [core, react, tanstack],
  ignorePatterns: [
    ...core.ignorePatterns,
    "**/.agents",
    "**/.claude",
    "**/.cursor",
    "**/.vscode",
    "packages/task-parser/training/testset/parity",
    "packages/google-cal/src/api-client",
    "apps/web/src/components/ui",
    "**/uniwind-types.d.ts",
    "packages/db/src/migrations",
  ],
  overrides: [
    {
      // Type checks skip plain JavaScript, so they miss an unknown name there.
      files: ["**/*.{js,cjs,mjs}"],
      env: { node: true },
      rules: { "no-undef": "error" },
    },
    {
      files: ["apps/native/**", "packages/**"],
      excludeFiles: ["packages/task-parser/training/**"],
      rules: {
        "no-restricted-properties": [
          "error",
          {
            message:
              "The phone app's engine (Hermes 260318099.0.5) has no toSorted, so this closes the app. Bun, which runs our tests, has it. Use [...array].sort().",
            property: "toSorted",
          },
        ],
        // It asks for toSorted.
        "unicorn/no-array-sort": "off",
      },
    },
    {
      files: ["apps/native/**"],
      rules: {
        // Native labels are not HTML form labels.
        "jsx-a11y/label-has-associated-control": "off",
        "no-restricted-imports": [
          "error",
          {
            paths: [
              {
                allowImportNames: ["LucideIcon", "LucideProps"],
                message: lucideIndex,
                name: "lucide-react-native",
              },
              { message: lucideIndex, name: "lucide-react-native/icons" },
            ],
          },
        ],
        "no-restricted-modules": [
          "error",
          { message: lucideIndex, name: "lucide-react-native" },
          { message: lucideIndex, name: "lucide-react-native/icons" },
        ],
        "no-restricted-syntax": [
          "error",
          ...bannedSyntax,
          {
            message: lucideIndex,
            selector:
              "ImportExpression[source.value=/^lucide-react-native(\\u002Ficons)?$/]",
          },
        ],
      },
    },
    {
      // Signing in sets a handful of cookies one by one. An inline comment
      // would change the desktop fingerprint and ship a desktop release.
      files: ["apps/electron/**"],
      rules: {
        "no-await-in-loop": "off",
        "unicorn/consistent-function-scoping": "off",
        "unicorn/import-style": "off",
      },
    },
    {
      // Expo reads its config files as CommonJS, and a test loads some modules
      // late, after its mocks.
      files: [
        "apps/native/**/*.config.js",
        "apps/native/**/*.test.tsx",
        "apps/native/test/render.ts",
      ],
      rules: { "node/global-require": "off", "unicorn/prefer-module": "off" },
    },
    {
      // Effect's `Service.use(...)` is not React's `use`, and its
      // `Effect.filter(list, check)` is not an array's.
      files: ["packages/api/**"],
      rules: {
        "react-hooks/rules-of-hooks": "off",
        "unicorn/no-array-method-this-argument": "off",
      },
    },
    {
      // `act` waits only for an async callback, `withResolvers<void>()` is a
      // promise with no value, a helper reads best beside the test that uses it,
      // and a test sends values through JSON on purpose.
      files: ["**/*.test.{ts,tsx}"],
      rules: {
        "node/callback-return": "off",
        "require-await": "off",
        "typescript/no-invalid-void-type": "off",
        "unicorn/consistent-function-scoping": "off",
        "unicorn/prefer-structured-clone": "off",
      },
    },
    {
      // They copy an object with a few fixed keys, not a growing list. Bun
      // 1.5.0 ignores a next-line comment for this rule inside a loop.
      files: [
        "apps/web/src/components/calendar/day-rows.tsx",
        "packages/task-parser/src/datetime/grammar.ts",
      ],
      rules: { "oxc/no-accumulating-spread": "off" },
    },
    {
      // It copies typed arrays, which a spread would turn into plain ones.
      files: ["packages/task-parser/src/model/**"],
      rules: { "unicorn/prefer-spread": "off" },
    },
    {
      // These talk through a MessagePort. It has no origin to name, and setting
      // `onmessage` is what starts it.
      files: ["packages/task-parser/src/worker{,-client}.ts"],
      rules: {
        "unicorn/prefer-add-event-listener": "off",
        "unicorn/require-post-message-target-origin": "off",
      },
    },
    {
      // Its random numbers come from 32-bit arithmetic.
      files: ["packages/task-parser/training/**"],
      rules: {
        "no-await-in-loop": "off",
        "no-bitwise": "off",
        "unicorn/prefer-math-trunc": "off",
      },
    },
    {
      files: [
        "packages/api/src/routers/tag/errors.ts",
        "packages/api/src/routers/task/errors.ts",
        "packages/api/src/webhooks/errors.ts",
        "packages/cronometer/src/errors.ts",
        "packages/google-cal/src/client.ts",
        "packages/whoop/src/errors.ts",
      ],
      rules: { "max-classes-per-file": "off" },
    },
  ],
  rules: {
    "class-methods-use-this": ["error", { ignoreOverrideMethods: true }],
    eqeqeq: ["error", "always", { null: "ignore" }],
    "func-names": ["error", "always", { generators: "never" }],
    "func-style": ["error", "declaration", { allowArrowFunctions: true }],
    "no-labels": ["error", { allowLoop: true }],
    "no-restricted-syntax": ["error", ...bannedSyntax],
    "no-undef-init": "error",
    // Functions and types may be used above their declaration.
    "no-use-before-define": [
      "error",
      { functions: false, typedefs: false, variables: false },
    ],
    "prefer-arrow-callback": ["error", { allowNamedFunctions: true }],
    "react/jsx-pascal-case": ["error", { allowAllCaps: true }],
    "react/no-array-index-key": "error",
    "react/no-unknown-property": "error",
    "react/no-unstable-nested-components": ["error", { allowAsProps: true }],
    "unicorn/no-useless-undefined": [
      "error",
      { checkArguments: false, checkArrowFunctionBody: false },
    ],
    // An `if` whose branches each do something reads better as an `if`.
    "unicorn/prefer-ternary": ["error", "only-single-line"],
    // Bundlers find a worker file only by its `./`.
    "unicorn/relative-url-style": ["error", "always"],
    "unicorn/switch-case-braces": ["error", "avoid"],

    // Off for good: each is wrong here, or only a matter of taste.
    "no-eq-null": "off", // `== null` covers undefined too, as eqeqeq allows.
    "no-inline-comments": "off",
    "prefer-destructuring": "off",
    "promise/avoid-new": "off", // Events and timers need `new Promise`.
    "promise/prefer-await-to-callbacks": "off", // It flags any `callback`.
    "react/hook-use-state": "off", // A value made once has no setter.
    "react/jsx-handler-names": "off",
    "react/no-unescaped-entities": "off", // It flags apostrophes in text.
    "unicorn/no-await-expression-member": "off",
    "unicorn/prefer-number-coercion": "off", // It would turn "16px" into NaN.
    "unicorn/throw-new-error": "off", // Effect's TaggedError isn't thrown.

    // Our code doesn't follow these yet.
    complexity: "off",
    "promise/always-return": "off",
    "promise/catch-or-return": "off",
    "promise/no-callback-in-promise": "off",
    "promise/no-promise-in-callback": "off",
    "promise/prefer-catch": "off",
    "react/globals": "off",
    "react/immutability": "off",
    "react/incompatible-library": "off",
    "react/jsx-no-constructed-context-values": "off",
    "react/memo-dependencies": "off",
    "react/no-clone-element": "off",
    "react/no-deriving-state-in-effects": "off",
    "react/no-object-type-as-default-prop": "off",
    "react/preserve-manual-memoization": "off",
    "react/refs": "off",
    "react/rule-suppression": "off",
    "react/set-state-in-effect": "off",
    "react/static-components": "off",
    "react/todo": "off",
  },
});
