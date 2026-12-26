import type { NativeStackNavigationOptions } from "expo-router/native-stack";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColor } from "@/hooks/use-color";

/** The header's worded buttons are in the title's face, as "Today" is. */
export const BAR_BUTTON_FONT = { fontFamily: "Geist-Medium" };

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
    scrollEdgeEffects: {
      // Left to iOS, a row's words showed sharp under the tab bar and
      // between the select bar's buttons.
      bottom: "soft",
      // A page draws the bar's background itself once it has scrolled
      // (`ScrolledBar`), so iOS's own fade is off.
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
