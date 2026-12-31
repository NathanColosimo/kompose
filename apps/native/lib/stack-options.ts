import type { NativeStackNavigationOptions } from "expo-router/native-stack";
import { useHeaderHeight } from "expo-router/react-navigation";
import { Dimensions, Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColor } from "@/hooks/use-color";
import { useIsWorkspace } from "@/lib/layout";

/** The header's worded buttons are in the title's face, as "Today" is. */
export const BAR_BUTTON_FONT = { fontFamily: "Geist-Medium" };

/** iOS's bar doesn't grow with the text size and its buttons barely do, so what is drawn in it grows no further than this. */
export const MAX_BAR_TEXT_SCALE = 1.2;

/**
 * How far a small iPad window's own buttons, at its top left, move a bar's
 * first button in.
 */
export function useWindowButtonsWidth() {
  const { height, width } = useWindowDimensions();
  // By area: a turned iPad may still tell the screen's old width and height.
  // The screen is read inside the comparison: in a variable of its own, React
  // Compiler keeps its first size.
  const isSmallWindow =
    Platform.OS === "ios" &&
    Platform.isPad &&
    width * height <
      Dimensions.get("screen").width * Dimensions.get("screen").height;
  return isSmallWindow ? 62 : 0;
}

/**
 * A page draws the bar's background itself once it has scrolled
 * (`ScrolledBar`), so iOS's own fade at the top is off.
 */
export const TAB_SCROLL_EDGE_EFFECTS = {
  // Left to iOS, a row's words showed sharp under the tab bar and
  // between the select bar's buttons.
  bottom: "soft",
  left: "automatic",
  right: "automatic",
  top: "hidden",
} as const satisfies NativeStackNavigationOptions["scrollEdgeEffects"];

function useStackTheme() {
  const textColor = useColor("text");
  const backgroundColor = useColor("background");
  return {
    contentStyle: { backgroundColor },
    headerShadowVisible: false,
    headerTintColor: textColor,
    headerTitleStyle: { color: textColor, ...BAR_BUTTON_FONT },
  };
}

export function useTabStackOptions(): NativeStackNavigationOptions {
  const theme = useStackTheme();
  const { right } = useSafeAreaInsets();
  return {
    ...theme,
    // A border, not padding, which holds back what a page draws over its
    // content too.
    contentStyle: {
      ...theme.contentStyle,
      borderColor: "transparent",
      borderRightWidth: right,
    },
    headerBackButtonDisplayMode: "minimal",
    headerTransparent: true,
    scrollEdgeEffects: TAB_SCROLL_EDGE_EFFECTS,
  };
}

/**
 * A tab's first screen. `TabTitle` has no glass of its own, so the bar is
 * opaque and the list doesn't scroll behind it.
 */
export function useTabRootScreenOptions(): NativeStackNavigationOptions {
  const backgroundColor = useColor("background");
  return {
    headerStyle: { backgroundColor },
    // Before `TabTitle`, or in its place a search, is drawn.
    headerTitle: "",
    headerTransparent: false,
  };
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

const SHORT_SHEET_MAX_HEIGHT = 0.85;

/** Spread `useShortSheetScrollProps()` onto the sheet's scroll view. */
export function useShortSheetScreenOptions(): NativeStackNavigationOptions {
  const theme = useStackTheme();
  return {
    ...theme,
    headerStyle: theme.contentStyle,
    presentation: "formSheet",
    sheetAllowedDetents: "fitToContents",
    sheetGrabberVisible: true,
  };
}

/**
 * iOS sizes the sheet to the scroll view's content, which starts under the
 * title bar, so the content is padded by the bar's height.
 */
export function useShortSheetScrollProps() {
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  // On iPad the sheet floats, clear of the home indicator.
  const indicator = useIsWorkspace() ? 0 : insets.bottom;
  const { height } = useWindowDimensions();
  return {
    contentContainerStyle: {
      paddingBottom: Math.max(16 - indicator, 0),
      paddingTop: headerHeight,
    },
    style: { maxHeight: height * SHORT_SHEET_MAX_HEIGHT },
  };
}
