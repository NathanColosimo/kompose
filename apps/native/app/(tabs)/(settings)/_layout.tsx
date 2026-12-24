import { Stack } from "expo-router/stack";
import { TabFrame } from "@/components/tab-frame";
import {
  useTabRootScreenOptions,
  useTabStackOptions,
} from "@/lib/stack-options";

export default function SettingsLayout() {
  return (
    <TabFrame>
      <Stack screenOptions={useTabStackOptions()}>
        <Stack.Screen
          name="settings/index"
          options={{ ...useTabRootScreenOptions(), title: "Settings" }}
        />
        <Stack.Screen
          name="settings/appearance"
          options={{ title: "Appearance" }}
        />
        <Stack.Screen name="settings/agents" options={{ title: "AI agents" }} />
        <Stack.Screen
          name="settings/sources/[scope]"
          options={{ title: "Metric sources" }}
        />
        {/* The page sets its title to the plugin's name. */}
        <Stack.Screen
          name="settings/connections/[plugin]"
          options={{ title: "" }}
        />
      </Stack>
    </TabFrame>
  );
}
