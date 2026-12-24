import { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColor } from "@/hooks/use-color";
import { useColorScheme } from "@/lib/color-scheme-context";
import { MENU_BACKGROUND } from "@/lib/theme";
import type * as Ios from "./page-bar";

/**
 * A pushed page starts below its bar, which is solid. A scroll view has no
 * insets on Android, so under a clear bar a page's top stayed behind it, and
 * the bar took the taps meant for its title.
 */
export const usePageBarOptions: typeof Ios.usePageBarOptions = () => ({
  // Android's animations setting doesn't reach a page's slide. Not "none":
  // the page came in blank for a frame.
  animation: useReducedMotion() ? "fade" : "default",
  headerStyle: { backgroundColor: useColor("background") },
});

export const usePageInsets: typeof Ios.usePageInsets = () => ({
  coveredTop: 0,
  paddingBottom: useSafeAreaInsets().bottom,
});

/** A menu's colour: in dark, a sheet as black as the page has no edge. */
export const useSheetShape: typeof Ios.useSheetShape = () => ({
  contentStyle: {
    backgroundColor: MENU_BACKGROUND[useColorScheme().colorScheme],
  },
  sheetCornerRadius: 28,
});
