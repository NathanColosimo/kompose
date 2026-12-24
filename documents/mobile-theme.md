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
- **Geist is the only typeface, on every surface, in three weights:** 400
  for text, 500 for tasks, events and buttons, 600 for headings, navigation
  and emphasis (the homepage's headline is 630). iOS's own controls and the
  desktop app's offline page keep the system font, and monospace is for code.
- **Fonts** use static Geist faces from the `geist` package on native.
  The web serves a variable WOFF2. The widget extension has its own font
  registration and links to the same native files.
- **Shadows** are React Native style props; there are no CSS shadow tokens
  on mobile.

## Keeping things in sync

Changing a colour:

1. Change `apps/web/src/index.css` first.
2. Copy the HSL values to `apps/native/global.css`, under both
   `@variant light` and `@variant dark`.
3. Update `THEME` in `apps/native/lib/theme.ts` with the rounded values.
   `theme/colors.ts` follows from it. Keep HSL strings here because
   the scroll fades insert opacity into them.
4. Match the full-colour widget palette in `targets/widget/Design/Theme.swift`.
   iOS controls the hue in Tinted and Clear modes.

Changing a font:

1. Put the `.ttf` files in `apps/native/assets/fonts/`.
2. List them in `app.json` under the `expo-font` plugin. This changes the
   app's fingerprint, so it ships in a new binary
   ([ci-cd.md](./ci-cd.md#what-changed-means)).
3. Use the PostScript names in Uniwind, navigation and the widget. Keep
   widget font links and the extension's `UIAppFonts` entries together.
4. Recalculate the medium face's advances in `block-fit.ts` from the font's
   horizontal metrics, in thousandths of an em. Calendar lanes use them
   before iOS lays out any text.
