import { Host } from "@expo/ui/jetpack-compose";
import type { ComponentProps } from "react";
import { useColorScheme } from "@/lib/color-scheme-context";
import { MENU_BACKGROUND, THEME } from "@/lib/theme";

type HostProps = ComponentProps<typeof Host>;

function materialColors(
  theme: typeof THEME.dark,
  { clock, menu }: { clock: string; menu: string }
) {
  return {
    onPrimary: theme.primaryForeground,
    onPrimaryContainer: theme.primaryForeground,
    onSurface: theme.foreground,
    onSurfaceVariant: theme.mutedForeground,
    onTertiaryContainer: theme.foreground,
    outline: theme.input,
    primary: theme.primary,
    // The clock's hour or minute being set.
    primaryContainer: theme.primary,
    surfaceContainerHighest: clock,
    surfaceContainerLow: menu,
    // AM or PM, whichever isn't chosen.
    surfaceContainerLowest: theme.card,
    // A menu's chosen row, and the clock's AM or PM.
    tertiaryContainer: theme.accent,
    // The type asks for hex, but any of React Native's colours will do.
  } as HostProps["colorOverrides"];
}

const COLORS = {
  dark: materialColors(THEME.dark, {
    clock: THEME.dark.accent,
    menu: MENU_BACKGROUND.dark,
  }),
  light: materialColors(THEME.light, {
    clock: THEME.light.secondary,
    menu: MENU_BACKGROUND.light,
  }),
};

/** Android's Compose parts in the app's colours, not the wallpaper's. */
export function ComposeHost(props: Omit<HostProps, "colorOverrides">) {
  const { colorScheme } = useColorScheme();
  return (
    <Host
      colorOverrides={COLORS[colorScheme]}
      colorScheme={colorScheme}
      {...props}
    />
  );
}
