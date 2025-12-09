import { Stack } from "expo-router/stack";
import { useWatchEditors } from "@/components/tasks/open-editor";
import { useColor } from "@/hooks/use-color";
import {
  useTabRootScreenOptions,
  useTabStackOptions,
} from "@/lib/stack-options";

export default function TasksLayout() {
  // Here because every tab's layout is mounted for as long as the app is open.
  useWatchEditors();
  const backgroundColor = useColor("background");
  return (
    <Stack screenOptions={useTabStackOptions()}>
      <Stack.Screen
        name="index"
        options={{
          ...useTabRootScreenOptions(),
          // The list fades under the bar for the selected tasks as iOS
          // fades it under the tab bar. Left to iOS, that bar gets no fade
          // and a row's words show between its buttons.
          scrollEdgeEffects: {
            bottom: "soft",
            left: "automatic",
            right: "automatic",
            top: "automatic",
          },
          title: "Tasks",
        }}
      />
      <Stack.Screen
        name="pick-date"
        options={{
          headerStyle: { backgroundColor },
          headerTransparent: false,
          presentation: "formSheet",
          sheetAllowedDetents: "fitToContents",
          sheetGrabberVisible: true,
          title: "Schedule",
        }}
      />
    </Stack>
  );
}
