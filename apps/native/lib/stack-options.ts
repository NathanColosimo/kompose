import type { NativeStackNavigationOptions } from "expo-router/native-stack";
import { useHeaderHeight } from "expo-router/react-navigation";
import { Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColor } from "@/hooks/use-color";
import { usePaneSize } from "@/lib/layout";

/** The header's worded buttons are in the title's face, as "Today" is. */
export const BAR_BUTTON_FONT = { fontFamily: "Geist-Medium" };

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

export function useTabStackOptions(): NativeStackNavigationOptions {
  const textColor = useColor("text");
  const backgroundColor = useColor("background");

  return {
    contentStyle: { backgroundColor },
    headerBackButtonDisplayMode: "minimal",
    headerShadowVisible: false,
    headerTintColor: textColor,
    headerTitleStyle: { color: textColor, ...BAR_BUTTON_FONT },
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

/**
 * `useHeaderHeight` for what is drawn with its page. The router goes by the
 * bars of iOS 18 until iOS has said how tall the bar is, which a busy start
 * hears up to 0.8 s late, and the page then moved by 4 to 38 points. While
 * the height is still the router's guess, this answers with iOS 27's bar.
 */
export function useBarHeight() {
  const height = useHeaderHeight();
  const { top } = useSafeAreaInsets();
  const window = useWindowDimensions();
  const pane = usePaneSize();
  if (
    Platform.OS !== "ios" ||
    Number.parseInt(Platform.Version, 10) < 27 ||
    // The router's guesses. 39 is the 44 of an iPhone with a Dynamic Island,
    // 32 a phone on its side.
    !(Platform.isPad ? [50] : [32, 39, 44]).includes(Math.ceil(height - top))
  ) {
    return height;
  }
  // An iPhone Duo has the bar's buttons beside the page, or opened and
  // upright beside the clock, inside the safe area.
  if (top === 0) {
    return 24;
  }
  // An inspector over the calendar starts under the calendar's bar.
  if (pane.height < window.height) {
    return 64;
  }
  return !Platform.isPad && window.width > 600 ? top : top + 54;
}

const SHORT_SHEET_MAX_HEIGHT = 0.85;

/** Spread `useShortSheetScrollProps()` onto the sheet's scroll view. */
export function useShortSheetScreenOptions(): NativeStackNavigationOptions {
  const textColor = useColor("text");
  const backgroundColor = useColor("background");

  return {
    contentStyle: { backgroundColor },
    headerShadowVisible: false,
    headerStyle: { backgroundColor },
    headerTintColor: textColor,
    headerTitleStyle: { color: textColor, ...BAR_BUTTON_FONT },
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
  const { height } = useWindowDimensions();
  return {
    contentContainerStyle: {
      paddingBottom: Math.max(16 - insets.bottom, 0),
      paddingTop: headerHeight,
    },
    style: { maxHeight: height * SHORT_SHEET_MAX_HEIGHT },
  };
}
