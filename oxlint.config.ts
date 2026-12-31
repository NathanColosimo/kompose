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
        // Expo's config files are CommonJS, and tests load React DOM late.
        "unicorn/prefer-module": "off",
      },
    },
    {
      // Signing in sets a handful of cookies one by one. An inline comment
      // would change the desktop fingerprint and ship a desktop release.
      files: ["apps/electron/src/main.ts"],
      rules: { "no-await-in-loop": "off" },
    },
    {
      // Effect's `Service.use(...)` is not React's `use`.
      files: ["packages/api/**"],
      rules: { "react-hooks/rules-of-hooks": "off" },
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
      // The model's loops need each item's index.
      files: ["packages/task-parser/src/model/**"],
      rules: { "unicorn/no-array-for-each": "off" },
    },
    {
      files: ["packages/task-parser/training/**"],
      rules: { "no-await-in-loop": "off", "no-bitwise": "off" },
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
    "no-eq-null": "off",
    "no-labels": ["error", { allowLoop: true }],
    "no-restricted-syntax": ["error", ...bannedSyntax],
    // Functions and types may be used above their declaration.
    "no-use-before-define": [
      "error",
      { functions: false, typedefs: false, variables: false },
    ],
    "prefer-arrow-callback": ["error", { allowNamedFunctions: true }],
    "react/no-array-index-key": "error",
    "react/no-unknown-property": "error",
    "react/no-unstable-nested-components": ["error", { allowAsProps: true }],
    "no-undef-init": "error",
    "unicorn/no-useless-undefined": [
      "error",
      { checkArguments: false, checkArrowFunctionBody: false },
    ],

    // Asks for toSorted, which closes the phone app (see above).
    "unicorn/no-array-sort": "off",

    // Wrong about Effect: `Schema.TaggedError(...)` makes a class and throws
    // nothing, and a generator may have nothing to yield or no name.
    "func-names": "off",
    "require-yield": "off",
    "unicorn/throw-new-error": "off",

    // Wrong about code we have: `async () => fn()` turns a throw into a
    // rejection, `return` in a `default` case, `Promise.withResolvers<void>()`,
    // `string & {}`, copies of typed arrays, messages to a worker, `<p
    // role="status">`, and the long fractions in color-mix.ts.
    "jsx-a11y/prefer-tag-over-role": "off",
    "no-useless-return": "off",
    "require-await": "off",
    "typescript/ban-types": "off",
    "typescript/no-invalid-void-type": "off",
    "unicorn/numeric-separators-style": "off",
    "unicorn/prefer-spread": "off",
    "unicorn/require-post-message-target-origin": "off",

    // Not how this code is written. Biome had no such rules, had them off, or
    // only warned about something close (complexity).
    complexity: "off",
    "func-style": "off",
    "import/no-named-as-default": "off",
    "import/no-named-as-default-member": "off",
    "no-inline-comments": "off",
    "no-promise-executor-return": "off",
    "node/callback-return": "off",
    "node/global-require": "off",
    "prefer-destructuring": "off",
    "promise/always-return": "off",
    "promise/avoid-new": "off",
    "promise/catch-or-return": "off",
    "promise/no-callback-in-promise": "off",
    "promise/no-promise-in-callback": "off",
    "promise/param-names": "off",
    "promise/prefer-await-to-callbacks": "off",
    "promise/prefer-catch": "off",
    "react/hook-use-state": "off",
    "react/jsx-handler-names": "off",
    "react/jsx-no-constructed-context-values": "off",
    "react/jsx-pascal-case": "off",
    "react/no-clone-element": "off",
    "react/no-object-type-as-default-prop": "off",
    "react/no-unescaped-entities": "off",
    "unicorn/catch-error-name": "off",
    "unicorn/consistent-assert": "off",
    "unicorn/consistent-existence-index-check": "off",
    "unicorn/consistent-function-scoping": "off",
    "unicorn/custom-error-definition": "off",
    "unicorn/escape-case": "off",
    "unicorn/explicit-timer-delay": "off",
    "unicorn/import-style": "off",
    "unicorn/no-array-method-this-argument": "off",
    "unicorn/no-array-reduce": "off",
    "unicorn/no-array-reverse": "off",
    "unicorn/no-await-expression-member": "off",
    "unicorn/no-confusing-array-with": "off",
    "unicorn/no-hex-escape": "off",
    "unicorn/no-magic-array-flat-depth": "off",
    "unicorn/no-negation-in-equality-check": "off",
    "unicorn/no-object-as-default-parameter": "off",
    "unicorn/no-useless-fallback-in-spread": "off",
    "unicorn/prefer-add-event-listener": "off",
    "unicorn/prefer-code-point": "off",
    "unicorn/prefer-default-parameters": "off",
    "unicorn/prefer-event-target": "off",
    "unicorn/prefer-import-meta-properties": "off",
    "unicorn/prefer-math-trunc": "off",
    "unicorn/prefer-number-coercion": "off",
    "unicorn/prefer-set-has": "off",
    "unicorn/prefer-string-replace-all": "off",
    "unicorn/prefer-structured-clone": "off",
    "unicorn/prefer-ternary": "off",
    "unicorn/prefer-type-error": "off",
    "unicorn/relative-url-style": "off",
    "unicorn/require-array-join-separator": "off",
    "unicorn/switch-case-braces": "off",
    "unicorn/text-encoding-identifier-case": "off",

    // React Compiler's checks. Where one fails, the compiler skips that
    // component, or in the web app, which doesn't use it, nothing happens.
    "react/globals": "off",
    "react/immutability": "off",
    "react/incompatible-library": "off",
    "react/memo-dependencies": "off",
    "react/no-deriving-state-in-effects": "off",
    "react/preserve-manual-memoization": "off",
    "react/refs": "off",
    "react/rule-suppression": "off",
    "react/set-state-in-effect": "off",
    "react/static-components": "off",
    "react/todo": "off",
  },
});
