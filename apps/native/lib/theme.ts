import { DarkTheme, DefaultTheme } from "expo-router";

/**
 * HSL equivalents of global.css for native navigation. Keep them in
 * sync with the CSS tokens; see documents/mobile-theme.md.
 */
export const THEME = {
  dark: {
    accent: "hsl(0, 0%, 16%)",
    accentForeground: "hsl(0, 0%, 97%)",
    background: "hsl(0, 0%, 0%)",
    border: "hsl(0, 0%, 14%)",
    card: "hsl(0, 0%, 6.3%)",
    cardForeground: "hsl(0, 0%, 97%)",
    destructive: "hsl(0, 84%, 60%)",
    destructiveForeground: "hsl(0, 0%, 100%)",
    foreground: "hsl(0, 0%, 97%)",
    input: "hsl(0, 0%, 24%)",
    muted: "hsl(0, 0%, 10%)",
    mutedForeground: "hsl(0, 0%, 68.6%)",
    popover: "hsl(0, 0%, 6.3%)",
    popoverForeground: "hsl(0, 0%, 97%)",
    primary: "hsl(0, 0%, 97%)",
    primaryForeground: "hsl(0, 0%, 0%)",
    ring: "hsl(0, 0%, 82%)",
    secondary: "hsl(0, 0%, 11%)",
    secondaryForeground: "hsl(0, 0%, 97%)",
  },
  light: {
    accent: "hsl(0, 0%, 92%)",
    accentForeground: "hsl(0, 0%, 8.2%)",
    background: "hsl(0, 0%, 99.2%)",
    border: "hsl(0, 0%, 89%)",
    card: "hsl(0, 0%, 100%)",
    cardForeground: "hsl(0, 0%, 8.2%)",
    destructive: "hsl(356, 62%, 42%)",
    destructiveForeground: "hsl(0, 0%, 100%)",
    foreground: "hsl(0, 0%, 8.2%)",
    input: "hsl(0, 0%, 78%)",
    muted: "hsl(0, 0%, 96%)",
    mutedForeground: "hsl(0, 0%, 35%)",
    popover: "hsl(0, 0%, 100%)",
    popoverForeground: "hsl(0, 0%, 8.2%)",
    primary: "hsl(0, 0%, 8.2%)",
    primaryForeground: "hsl(0, 0%, 100%)",
    ring: "hsl(0, 0%, 22%)",
    secondary: "hsl(0, 0%, 95%)",
    secondaryForeground: "hsl(0, 0%, 8.2%)",
  },
};

/**
 * Android's menus: in dark, lighter than the page and its cards, as a shadow
 * can't show there. A `Stack.Toolbar` takes it as its `backgroundColor`, and
 * needs `buttonContainerColor="transparent"` too: unset, its buttons are drawn
 * on this color. iOS has neither.
 */
export const MENU_BACKGROUND = {
  dark: THEME.dark.secondary,
  light: THEME.light.popover,
};

function navigationTheme(mode: keyof typeof THEME) {
  const base = mode === "dark" ? DarkTheme : DefaultTheme;
  const { background, border, card, destructive, foreground, primary } =
    THEME[mode];
  return {
    ...base,
    colors: {
      ...base.colors,
      background,
      border,
      card,
      notification: destructive,
      primary,
      text: foreground,
    },
  };
}

export const NAV_THEME = {
  dark: navigationTheme("dark"),
  light: navigationTheme("light"),
};
