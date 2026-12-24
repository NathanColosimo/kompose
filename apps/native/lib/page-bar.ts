import type { NativeStackNavigationOptions } from "expo-router/native-stack";
import { useHeaderHeight } from "expo-router/react-navigation";

/** A pushed page lies under its bar, which has no background (`ScrolledBar`). */
export function usePageBarOptions(): NativeStackNavigationOptions {
  return { headerTransparent: true };
}

/**
 * How much of a page its bar covers, and the padding its scroll view needs
 * to end above the home indicator: none, as iOS insets a scroll view there.
 */
export function usePageInsets() {
  return { coveredTop: useHeaderHeight(), paddingBottom: 0 };
}

/** iOS rounds a sheet itself. */
export function useSheetShape(): NativeStackNavigationOptions {
  return {};
}
