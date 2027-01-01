import { visibleDaysCountAtom } from "@kompose/state/atoms/current-date";
import { NativeTabs } from "expo-router/native-tabs";
import { useAtomValue } from "jotai";
import { useWindowDimensions } from "react-native";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import calendarIcon from "@/assets/icons/calendar.png";
import settingsIcon from "@/assets/icons/settings.png";
import tasksIcon from "@/assets/icons/tasks.png";
import { useColor } from "@/hooks/use-color";
import { PaneSizeContext } from "@/lib/layout";

export const unstable_settings = { initialRouteName: "(tasks)" };

/** Material's bar, without the navigation bar under it. */
const TAB_BAR_PT = 80;

/**
 * Android's tab bar covers the bottom of its screens. The room for it is
 * made here, not by the tabs (`disableAutomaticContentInsets`), so the
 * screens know their size.
 */
export default function TabLayout() {
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const barHeight = TAB_BAR_PT + insets.bottom;
  const room = {
    contentStyle: { paddingBottom: barHeight },
    disableAutomaticContentInsets: true,
  };
  const accent = useColor("accent");
  // Read here too, so the day count is in before the calendar's view is.
  useAtomValue(visibleDaysCountAtom);
  return (
    <SafeAreaInsetsContext value={{ ...insets, bottom: 0 }}>
      <PaneSizeContext value={{ height: height - barHeight, width }}>
        <NativeTabs
          backgroundColor={useColor("background")}
          iconColor={{
            default: useColor("mutedForeground"),
            selected: useColor("foreground"),
          }}
          indicatorColor={accent}
          labelVisibilityMode="unlabeled"
          rippleColor={accent}
        >
          <NativeTabs.Trigger name="(tasks)" {...room}>
            <NativeTabs.Trigger.Label>Tasks</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon src={tasksIcon} />
          </NativeTabs.Trigger>
          {/* Tapped again it goes to now. Going to the top first, it jumped. */}
          <NativeTabs.Trigger name="(calendar)" {...room} disableScrollToTop>
            <NativeTabs.Trigger.Label>Calendar</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon src={calendarIcon} />
          </NativeTabs.Trigger>
          <NativeTabs.Trigger name="(settings)" {...room}>
            <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon src={settingsIcon} />
          </NativeTabs.Trigger>
        </NativeTabs>
      </PaneSizeContext>
    </SafeAreaInsetsContext>
  );
}
