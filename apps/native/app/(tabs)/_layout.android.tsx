import { NativeTabs } from "expo-router/native-tabs";
import { useAtomValue } from "jotai";
import calendar from "@/assets/images/tabs/calendar.png";
import calendarSelected from "@/assets/images/tabs/calendar-selected.png";
import settings from "@/assets/images/tabs/settings.png";
import settingsSelected from "@/assets/images/tabs/settings-selected.png";
import tasks from "@/assets/images/tabs/tasks.png";
import tasksSelected from "@/assets/images/tabs/tasks-selected.png";
import { isSelectingTasksAtom } from "@/components/tasks/task-selection";
import { Workspace } from "@/components/workspace/workspace";
import { useColor } from "@/hooks/use-color";
import { useIsWorkspace } from "@/lib/layout";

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
  const fontFamily = "Geist-Medium";
  const isSelectingTasks = useAtomValue(isSelectingTasksAtom);

  if (useIsWorkspace()) {
    return <Workspace />;
  }

  return (
    <NativeTabs
      backgroundColor={background}
      // The toolbar for the selected tasks takes the tab bar's place.
      hidden={isSelectingTasks}
      iconColor={{ default: color, selected: selectedColor }}
      indicatorColor={accent}
      labelStyle={{
        default: { color, fontFamily },
        selected: { color: selectedColor, fontFamily },
      }}
      rippleColor={accent}
    >
      <NativeTabs.Trigger name="(tasks)">
        <NativeTabs.Trigger.Label>Tasks</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={{ default: tasks, selected: tasksSelected }}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(calendar)">
        <NativeTabs.Trigger.Label>Calendar</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={{ default: calendar, selected: calendarSelected }}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(settings)">
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={{ default: settings, selected: settingsSelected }}
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
