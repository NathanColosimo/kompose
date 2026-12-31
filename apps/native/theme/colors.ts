import { Platform } from "react-native";
import { THEME } from "@/lib/theme";

/** Android fills selected text with it; iOS only tints it. */
const isFill = Platform.OS === "android";

export const Colors = {
  dark: {
    ...THEME.dark,
    red: "#FF453A",
    refreshTint: THEME.dark.primary,
    selection: isFill ? "hsl(0, 0%, 45%)" : THEME.dark.foreground,
    text: THEME.dark.foreground,
    textMuted: THEME.dark.mutedForeground,
  },
  light: {
    ...THEME.light,
    red: "#FF3B30",
    refreshTint: THEME.light.primary,
    selection: isFill ? "hsl(0, 0%, 65%)" : THEME.light.foreground,
    text: THEME.light.foreground,
    textMuted: THEME.light.mutedForeground,
  },
};
