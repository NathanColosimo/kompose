import type { Stack } from "expo-router/stack";
import type { ComponentProps } from "react";
import { useColor } from "@/hooks/use-color";

/**
 * The header every tab's stack shares: the app's serif for titles, no
 * background of its own (content scrolls under it and iOS fades the edge),
 * and bar buttons in the text colour.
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
