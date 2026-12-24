import { useAtomValue } from "jotai";
import type { ComponentProps } from "react";
import { useWindowDimensions, View } from "react-native";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { isSelectingTasksAtom } from "@/components/tasks/task-selection";
import { PaneSizeContext } from "@/lib/layout";
import type * as Ios from "./tab-frame";

/** Material's bar is this tall while its labels keep their size. */
const TAB_BAR_PT = 80;

/**
 * Android's tab bar is below a tab's screen, not over it. The room for it is
 * made here and not by the tabs (`disableAutomaticContentInsets`): once, as
 * the keyboard came up, everything was placed as if their padding, set
 * natively, was gone.
 */
export function TabFrame({ children }: ComponentProps<typeof Ios.TabFrame>) {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isBarHidden = useAtomValue(isSelectingTasksAtom);
  const height = window.height - insets.bottom - (isBarHidden ? 0 : TAB_BAR_PT);
  return (
    <View style={{ height }}>
      <SafeAreaInsetsContext value={{ ...insets, bottom: 0 }}>
        <PaneSizeContext value={{ height, width: window.width }}>
          {children}
        </PaneSizeContext>
      </SafeAreaInsetsContext>
    </View>
  );
}
