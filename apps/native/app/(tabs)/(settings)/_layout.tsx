import { Stack } from "expo-router/stack";
import {
  useTabRootScreenOptions,
  useTabStackOptions,
} from "@/lib/stack-options";

export default function SettingsLayout() {
  return (
    <Stack screenOptions={useTabStackOptions()}>
      <Stack.Screen
        name="settings/index"
        options={{ ...useTabRootScreenOptions(), title: "Settings" }}
      />
      <Stack.Screen name="settings/account" options={{ title: "Account" }} />
      <Stack.Screen
        name="settings/appearance"
        options={{ title: "Appearance" }}
      />
      <Stack.Screen
        name="settings/notifications"
        options={{ title: "Notifications" }}
      />
      <Stack.Screen name="settings/agents" options={{ title: "AI agents" }} />
      {/* The page sets its title to the plugin's name. */}
      <Stack.Screen
        name="settings/connections/[plugin]"
        options={{ title: "" }}
      />
    </Stack>
  );
}
