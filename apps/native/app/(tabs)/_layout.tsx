import { visibleDaysCountAtom } from "@kompose/state/atoms/current-date";
import { NativeTabs } from "expo-router/native-tabs";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { isSelectingTasksAtom } from "@/components/tasks/task-selection";
import { Workspace } from "@/components/workspace/workspace";
import { useAppleHealthSync } from "@/hooks/use-apple-health-sync";
import { useColor } from "@/hooks/use-color";
import { isWorkspaceViewReadAtom } from "@/lib/calendar-view";
import { useIsWorkspace } from "@/lib/layout";

export const unstable_settings = { initialRouteName: "(tasks)" };

// Each tab uses a Stack for headers, which NativeTabs does not render.
export default function TabLayout() {
  useAppleHealthSync();
  const tintColor = useColor("foreground");
  const isSelectingTasks = useAtomValue(isSelectingTasksAtom);
  const [focusedTab, setFocusedTab] = useState("(tasks)");
  const isWorkspace = useIsWorkspace();
  // The day count is read here too, so it's in before the view is.
  useAtomValue(visibleDaysCountAtom);
  const isViewRead = useAtomValue(isWorkspaceViewReadAtom);

  // A wide window lays the same routes out side by side.
  if (isWorkspace) {
    // Drawn sooner, it showed the week before the saved view.
    return isViewRead ? <Workspace /> : null;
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
      <NativeTabs.Trigger
        // The hours have their own, and the tab bar would count twice.
        disableAutomaticContentInsets
        name="(calendar)"
      >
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
