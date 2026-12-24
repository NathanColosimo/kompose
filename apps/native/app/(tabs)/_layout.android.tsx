import { NativeTabs } from "expo-router/native-tabs";
import { useAtomValue } from "jotai";
import { useWindowDimensions } from "react-native";
import calendar from "@/assets/images/tabs/calendar.png";
import calendarSelected from "@/assets/images/tabs/calendar-selected.png";
import settings from "@/assets/images/tabs/settings.png";
import settingsSelected from "@/assets/images/tabs/settings-selected.png";
import tasks from "@/assets/images/tabs/tasks.png";
import tasksSelected from "@/assets/images/tabs/tasks-selected.png";
import { isSelectingTasksAtom } from "@/components/tasks/task-selection";
import { useColor } from "@/hooks/use-color";

export const unstable_settings = { initialRouteName: "(tasks)" };

/**
 * Material's tab bar, in Kompose's colors: left out, it takes the wallpaper's.
 * The icons are bitmaps because it can't draw one from a vector drawable.
 */
export default function TabLayout() {
  const accent = useColor("accent");
  const background = useColor("card");
  const color = useColor("mutedForeground");
  const selectedColor = useColor("foreground");
  // As on iOS, a label keeps its size when text is made larger. `TabFrame`
  // counts on it.
  const label = {
    fontFamily: "Geist-Medium",
    fontSize: 12 / useWindowDimensions().fontScale,
  };
  const isSelectingTasks = useAtomValue(isSelectingTasksAtom);

  return (
    <NativeTabs
      backgroundColor={background}
      // The toolbar for the selected tasks takes the tab bar's place.
      hidden={isSelectingTasks}
      iconColor={{ default: color, selected: selectedColor }}
      indicatorColor={accent}
      labelStyle={{
        default: { ...label, color },
        selected: { ...label, color: selectedColor },
      }}
      rippleColor={accent}
    >
      <NativeTabs.Trigger disableAutomaticContentInsets name="(tasks)">
        <NativeTabs.Trigger.Label>Tasks</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={{ default: tasks, selected: tasksSelected }}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger disableAutomaticContentInsets name="(calendar)">
        <NativeTabs.Trigger.Label>Calendar</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={{ default: calendar, selected: calendarSelected }}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger disableAutomaticContentInsets name="(settings)">
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={{ default: settings, selected: settingsSelected }}
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
