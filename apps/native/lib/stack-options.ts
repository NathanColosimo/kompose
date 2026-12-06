import { useHeaderHeight } from "expo-router/react-navigation";
import type { Stack } from "expo-router/stack";
import type { ComponentProps } from "react";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
      // What scrolls fades under the tab bar and the bar for selected
      // tasks. Left to iOS, a row's words showed sharp under the tab bar on
      // "Schedule a task" and between the select bar's buttons.
      bottom: "soft",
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
 * A page pushed over the tabs, for a task or an event: the whole screen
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

/** A short sheet grows with its content up to this much of the screen. */
const SHORT_SHEET_MAX_HEIGHT = 0.85;

/**
 * A sheet over the tabs, for something small (a tag, a list to tick): as
 * tall as its content, with a grabber, a native title bar and the page's
 * own background. Swiping it down closes it, and iOS lifts it over the
 * keyboard. Spread `useShortSheetScrollProps()` onto its scroll view.
 */
export function useShortSheetScreenOptions(): ComponentProps<
  typeof Stack.Screen
>["options"] {
  const textColor = useColor("text");
  const backgroundColor = useColor("background");

  return {
    contentStyle: { backgroundColor },
    headerShadowVisible: false,
    headerStyle: { backgroundColor },
    headerTintColor: textColor,
    headerTitleStyle: { color: textColor, fontFamily: "Sentient-Medium" },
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
