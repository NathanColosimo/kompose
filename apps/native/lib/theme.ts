import { DarkTheme, DefaultTheme } from "expo-router";

/**
 * HSL equivalents of global.css for native navigation. Keep them in
 * sync with the CSS tokens; see documents/mobile-theme.md.
 */
export const THEME = {
  dark: {
    background: "hsl(0, 0%, 0%)",
    border: "hsl(0, 0%, 14%)",
    card: "hsl(0, 0%, 6.3%)",
    destructive: "hsl(0, 84%, 60%)",
    foreground: "hsl(0, 0%, 97%)",
    mutedForeground: "hsl(0, 0%, 68.6%)",
    primary: "hsl(0, 0%, 97%)",
    primaryForeground: "hsl(0, 0%, 0%)",
  },
  light: {
    background: "hsl(0, 0%, 99.2%)",
    border: "hsl(0, 0%, 89%)",
    card: "hsl(0, 0%, 100%)",
    destructive: "hsl(356, 62%, 42%)",
    foreground: "hsl(0, 0%, 8.2%)",
    mutedForeground: "hsl(0, 0%, 35%)",
    primary: "hsl(0, 0%, 8.2%)",
    primaryForeground: "hsl(0, 0%, 100%)",
  },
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
