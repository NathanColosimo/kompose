import { THEME } from "@/lib/theme";

export const Colors = {
  dark: {
    ...THEME.dark,
    red: "#FF453A",
    refreshTint: THEME.dark.primary,
    text: THEME.dark.foreground,
    textMuted: THEME.dark.mutedForeground,
  },
  light: {
    ...THEME.light,
    red: "#FF3B30",
    refreshTint: THEME.light.primary,
    text: THEME.light.foreground,
    textMuted: THEME.light.mutedForeground,
  },
};
