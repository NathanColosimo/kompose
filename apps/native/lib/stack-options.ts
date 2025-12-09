import type { Stack } from "expo-router/stack";
import type { ComponentProps } from "react";
import { useColor } from "@/hooks/use-color";

/**
 * The header every tab's stack shares: the app's serif for titles, no
 * background of its own, and bar buttons in the text colour. A page draws
 * the bar's background itself once it has scrolled (`ScrolledBar`), so
 * iOS's own fade at the top is off.
 */
export function useTabStackOptions(): ComponentProps<
  typeof Stack
>["screenOptions"] {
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
 * A tab's first screen: an opaque bar in the page's colour. Its title is a
 * bar item at the left of the bar (`TabTitle`), which has no glass of its
 * own, so the list must not scroll behind it.
 */
export function useTabRootScreenOptions(): ComponentProps<
  typeof Stack.Screen
>["options"] {
  const backgroundColor = useColor("background");
  return { headerStyle: { backgroundColor }, headerTransparent: false };
}

/**
 * A page pushed over the tabs, for a task, an event or a tag: the whole screen
 * under a bar with no title and no background, so the page's own heading is
 * the first thing in its content. The swipe back comes with it.
 */
export function usePageScreenOptions(): ComponentProps<
  typeof Stack.Screen
>["options"] {
  return {
    ...useTabStackOptions(),
    // Held down, iOS's Back button would list the tabs under their route's
    // name.
    headerBackButtonMenuEnabled: false,
    headerTitle: "",
  };
}
