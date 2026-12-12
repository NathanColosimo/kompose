import { DarkTheme, DefaultTheme } from "expo-router";

/**
 * Rounded HSL equivalents of global.css for native navigation. Keep them in
 * sync with the CSS tokens; see documents/mobile-theme.md.
 */
export const THEME = {
  dark: {
    accent: "hsl(0, 0%, 21%)",
    accentForeground: "hsl(53, 16%, 79%)",
    background: "hsl(0, 0%, 8%)",
    border: "hsl(0, 0%, 17%)",
    card: "hsl(0, 0%, 11%)",
    cardForeground: "hsl(39, 23%, 88%)",
    destructive: "hsl(0, 84%, 60%)",
    destructiveForeground: "hsl(0, 0%, 100%)",
    foreground: "hsl(39, 23%, 88%)",
    input: "hsl(0, 0%, 17%)",
    muted: "hsl(0, 0%, 16%)",
    mutedForeground: "hsl(38, 6%, 62%)",
    popover: "hsl(0, 0%, 11%)",
    popoverForeground: "hsl(39, 23%, 88%)",
    primary: "hsl(53, 16%, 79%)",
    primaryForeground: "hsl(0, 0%, 21%)",
    ring: "hsl(53, 16%, 79%)",
    secondary: "hsl(0, 0%, 13%)",
    secondaryForeground: "hsl(53, 16%, 79%)",
  },
  light: {
    accent: "hsl(60, 3%, 88%)",
    accentForeground: "hsl(0, 0%, 18%)",
    background: "hsl(60, 7%, 97%)",
    border: "hsl(60, 3%, 85%)",
    card: "hsl(0, 0%, 100%)",
    cardForeground: "hsl(0, 0%, 12%)",
    destructive: "hsl(356, 62%, 42%)",
    destructiveForeground: "hsl(0, 0%, 100%)",
    foreground: "hsl(0, 0%, 12%)",
    input: "hsl(60, 3%, 77%)",
    muted: "hsl(60, 2%, 91%)",
    mutedForeground: "hsl(60, 1%, 35%)",
    popover: "hsl(0, 0%, 100%)",
    popoverForeground: "hsl(0, 0%, 12%)",
    primary: "hsl(0, 0%, 18%)",
    primaryForeground: "hsl(0, 0%, 100%)",
    ring: "hsl(0, 0%, 18%)",
    secondary: "hsl(60, 3%, 93%)",
    secondaryForeground: "hsl(0, 0%, 18%)",
  },
};

export const NAV_THEME: Record<"light" | "dark", typeof DefaultTheme> = {
  dark: {
    ...DarkTheme,
    colors: {
      ...DarkTheme.colors,
      background: THEME.dark.background,
      border: THEME.dark.border,
      card: THEME.dark.card,
      notification: THEME.dark.destructive,
      primary: THEME.dark.primary,
      text: THEME.dark.foreground,
    },
  },
  light: {
    ...DefaultTheme,
    colors: {
      ...DefaultTheme.colors,
      background: THEME.light.background,
      border: THEME.light.border,
      card: THEME.light.card,
      notification: THEME.light.destructive,
      primary: THEME.light.primary,
      text: THEME.light.foreground,
    },
  },
};
