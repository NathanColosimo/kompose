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
    mutedForeground: "hsl(38, 5%, 54%)",
    popover: "hsl(0, 0%, 11%)",
    popoverForeground: "hsl(39, 23%, 88%)",
    primary: "hsl(53, 16%, 79%)",
    primaryForeground: "hsl(0, 0%, 21%)",
    ring: "hsl(53, 16%, 79%)",
    secondary: "hsl(0, 0%, 13%)",
    secondaryForeground: "hsl(53, 16%, 79%)",
    sidebar: "hsl(0, 0%, 6%)",
  },
  light: {
    accent: "hsl(52, 23%, 87%)",
    accentForeground: "hsl(0, 0%, 18%)",
    background: "hsl(42, 28%, 88%)",
    border: "hsl(42, 20%, 78%)",
    card: "hsl(41, 42%, 93%)",
    cardForeground: "hsl(0, 0%, 12%)",
    destructive: "hsl(0, 72%, 42%)",
    destructiveForeground: "hsl(0, 0%, 100%)",
    foreground: "hsl(0, 0%, 12%)",
    input: "hsl(42, 20%, 78%)",
    muted: "hsl(42, 19%, 77%)",
    mutedForeground: "hsl(40, 7%, 35%)",
    popover: "hsl(41, 42%, 93%)",
    popoverForeground: "hsl(0, 0%, 12%)",
    primary: "hsl(0, 0%, 18%)",
    primaryForeground: "hsl(52, 23%, 87%)",
    ring: "hsl(0, 0%, 18%)",
    secondary: "hsl(42, 20%, 81%)",
    secondaryForeground: "hsl(0, 0%, 18%)",
    sidebar: "hsl(42, 26%, 85%)",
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
