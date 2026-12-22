import { Stack } from "expo-router/stack";
import { useCSSVariable } from "uniwind";
import { TabFrame } from "@/components/tab-frame";
import { useWatchEditors } from "@/components/tasks/open-editor";
import { useColor } from "@/hooks/use-color";
import { useWorkspaceRole } from "@/lib/layout";
import { SHEET_SHAPE } from "@/lib/page-bar";
import {
  useTabRootScreenOptions,
  useTabStackOptions,
} from "@/lib/stack-options";

export default function TasksLayout() {
  // Here because every tab's layout is mounted for as long as the app is open.
  useWatchEditors();
  const backgroundColor = useColor("background");
  // The sidebar's tint in the workspace, the page colour on a phone.
  const sidebar = useCSSVariable("--color-sidebar");
  const surface =
    useWorkspaceRole() === "sidebar" && typeof sidebar === "string"
      ? sidebar
      : backgroundColor;
  return (
    <TabFrame>
      <Stack screenOptions={useTabStackOptions()}>
        <Stack.Screen
          name="index"
          options={{
            ...useTabRootScreenOptions(),
            contentStyle: { backgroundColor: surface },
            headerStyle: { backgroundColor: surface },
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
            ...SHEET_SHAPE,
          }}
        />
      </Stack>
    </TabFrame>
  );
}
