# Mobile theme

The iPhone app's colours and fonts, and what to change together.

- **The web is the source of truth.** `apps/web/src/index.css` holds the
  palette; mobile copies the same HSL values.
- **Uniwind resolves the tokens** in `apps/native/global.css` (`@layer
  theme` with `@variant light` and `@variant dark`), which is what class
  names like `bg-background` read. Switching is `Uniwind.setTheme("light" |
  "dark" | "system")`.
- **Native navigation can't read CSS,** so `lib/theme.ts` repeats the
  colours as values (`THEME`, rounded from the CSS, and `NAV_THEME` for
  headers and tab bars). `theme/colors.ts` derives `Colors` from `THEME` for
  code that needs a colour in JavaScript (`useColor`).
- **`lib/color-scheme-context.tsx`** wraps Uniwind's theme state and saves
  the choice in SecureStore; `restoreColorScheme()` applies it once from the
  root layout at launch.
- **Fonts:** Sentient, bundled as static `.ttf` files through the
  `expo-font` plugin (the web self-hosts variable `.woff2`). `--font-sans` is
  `Sentient-Regular` and `--font-serif` is `Sentient-Italic`.
- **Shadows** are React Native style props; there are no CSS shadow tokens
  on mobile.

## Keeping things in sync

Changing a colour:

1. Change `apps/web/src/index.css` first.
2. Copy the HSL values to `apps/native/global.css`, under both
   `@variant light` and `@variant dark`.
3. Update `THEME` in `apps/native/lib/theme.ts` with the rounded values.
   `theme/colors.ts` follows from it.

Changing a font:

1. Put the `.ttf` files in `apps/native/assets/fonts/`.
2. List them in `app.json` under the `expo-font` plugin. This changes the
   app's fingerprint, so it ships in a new binary
   ([ci-cd.md](./ci-cd.md#what-changed-means)).
3. Update the font families in `global.css`'s `@theme`.
