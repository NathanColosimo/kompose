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

/**
 * A sheet over the tabs, for an editor: the iOS page sheet, with a native
 * title bar and the page's own background. Swiping it down closes it.
 * `presentation: "formSheet"` would add a grabber and detents, but in
 * react-native-screens 4.30 it slides its content up under the title bar
 * when the keyboard opens.
 */
export function useSheetScreenOptions(): ComponentProps<
  typeof Stack.Screen
>["options"] {
  const textColor = useColor("text");
  const backgroundColor = useColor("background");

  return {
    contentStyle: { backgroundColor },
    headerShadowVisible: false,
    headerTintColor: textColor,
    headerTitleStyle: { color: textColor, fontFamily: "Sentient-Medium" },
    headerStyle: { backgroundColor },
    presentation: "modal",
  };
}
