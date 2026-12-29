import { THEME } from "@/lib/theme";

export const Colors = {
  dark: {
    ...THEME.dark,
    refreshTint: THEME.dark.primary,
    text: THEME.dark.foreground,
    textMuted: THEME.dark.mutedForeground,
  },
  light: {
    ...THEME.light,
    refreshTint: THEME.light.primary,
    text: THEME.light.foreground,
    textMuted: THEME.light.mutedForeground,
  },
};
