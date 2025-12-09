import type { NativeStackNavigationOptions } from "expo-router/native-stack";
import { useColor } from "@/hooks/use-color";

/**
 * A page draws the bar's background itself once it has scrolled
 * (`ScrolledBar`), so iOS's own fade at the top is off.
 */
export function useTabStackOptions(): NativeStackNavigationOptions {
  const textColor = useColor("text");
  const backgroundColor = useColor("background");

  return {
    contentStyle: { backgroundColor },
    headerBackButtonDisplayMode: "minimal",
    headerShadowVisible: false,
    headerTintColor: textColor,
    headerTitleStyle: { color: textColor, fontFamily: "Sentient-Medium" },
    headerTransparent: true,
    scrollEdgeEffects: {
      bottom: "automatic",
      left: "automatic",
      right: "automatic",
      top: "hidden",
    },
  };
}

/**
 * A tab's first screen. `TabTitle` has no glass of its own, so the bar is
 * opaque and the list doesn't scroll behind it.
 */
export function useTabRootScreenOptions(): NativeStackNavigationOptions {
  const backgroundColor = useColor("background");
  return { headerStyle: { backgroundColor }, headerTransparent: false };
}

export function usePageScreenOptions(): NativeStackNavigationOptions {
  return {
    ...useTabStackOptions(),
    // Held down, iOS's Back button would list the tabs under their route's
    // name.
    headerBackButtonMenuEnabled: false,
    headerTitle: "",
  };
}
