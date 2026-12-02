import { useHeaderHeight } from "expo-router/react-navigation";
import type { Stack } from "expo-router/stack";
import type { ComponentProps } from "react";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
 * `useShortSheetScreenOptions` is not for a sheet with a text field: in
 * react-native-screens 4.30 a form sheet slides its content up under the
 * title bar when the keyboard opens.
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

/** A short sheet grows with its content up to this much of the screen. */
const SHORT_SHEET_MAX_HEIGHT = 0.85;

/**
 * A sheet for a short list with nothing to type: as tall as its content,
 * with a grabber. Spread `useShortSheetScrollProps()` onto its scroll view.
 */
export function useShortSheetScreenOptions(): ComponentProps<
  typeof Stack.Screen
>["options"] {
  return {
    ...useSheetScreenOptions(),
    presentation: "formSheet",
    sheetAllowedDetents: "fitToContents",
    sheetGrabberVisible: true,
  };
}

/**
 * What a short sheet's scroll view needs for the sheet to fit it. iOS sizes
 * the sheet to the scroll view's content, which starts under the title bar,
 * so the content is padded by the bar's height; and a list longer than the
 * screen stops growing the sheet and scrolls instead. Under the content
 * iOS leaves the height of the home indicator's strip, which is margin
 * enough; a phone with no strip gets one.
 */
export function useShortSheetScrollProps() {
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return {
    contentContainerStyle: {
      paddingBottom: Math.max(16 - insets.bottom, 0),
      paddingTop: headerHeight,
    },
    style: { maxHeight: height * SHORT_SHEET_MAX_HEIGHT },
  };
}
