import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColor } from "@/hooks/use-color";
import type * as Ios from "./page-bar";

/**
 * A pushed page starts below its bar, which is solid. A scroll view has no
 * insets on Android, so under a clear bar a page's top stayed behind it, and
 * the bar took the taps meant for its title.
 */
export const usePageBarOptions: typeof Ios.usePageBarOptions = () => ({
  headerStyle: { backgroundColor: useColor("background") },
});

export const usePageInsets: typeof Ios.usePageInsets = () => ({
  coveredTop: 0,
  paddingBottom: useSafeAreaInsets().bottom,
});

/** A card's colour: on the page's black, a black sheet has no edge. */
export const useSheetShape: typeof Ios.useSheetShape = () => ({
  contentStyle: { backgroundColor: useColor("card") },
  sheetCornerRadius: 28,
});
