import { NativeTabs } from "expo-router/native-tabs";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { isSelectingTasksAtom } from "@/components/tasks/task-selection";
import { Workspace } from "@/components/workspace/workspace";
import { useAppleHealthSync } from "@/hooks/use-apple-health-sync";
import { useColor } from "@/hooks/use-color";
import { useIsWorkspace } from "@/lib/layout";

export const unstable_settings = { initialRouteName: "(tasks)" };

// Each tab uses a Stack for headers, which NativeTabs does not render.
export default function TabLayout() {
  useAppleHealthSync();
  const tintColor = useColor("foreground");
  const isSelectingTasks = useAtomValue(isSelectingTasksAtom);
  const [focusedTab, setFocusedTab] = useState("(tasks)");
  const isWorkspace = useIsWorkspace();

  // A wide window lays the same routes out side by side.
  if (isWorkspace) {
    return <Workspace />;
  }

  // Labels are hidden, not left out: a hidden label is still the tab's name
  // for VoiceOver.
  return (
    <NativeTabs
      // The toolbar for the selected tasks takes the tab bar's place.
      hidden={isSelectingTasks}
      // Not on the calendar: minimized, the bar is a button at its left,
      // over the tray's button, and a press there only grew it back.
      minimizeBehavior={focusedTab === "(calendar)" ? "never" : "onScrollDown"}
      screenListeners={({ route }) => ({
        focus: () => setFocusedTab(route.name),
      })}
      tintColor={tintColor}
    >
      <NativeTabs.Trigger name="(tasks)">
        <NativeTabs.Trigger.Label hidden>Tasks</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{
            default: "checkmark.circle",
            selected: "checkmark.circle.fill",
          }}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(calendar)">
        <NativeTabs.Trigger.Label hidden>Calendar</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="calendar" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(settings)">
        <NativeTabs.Trigger.Label hidden>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "gearshape", selected: "gearshape.fill" }}
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
