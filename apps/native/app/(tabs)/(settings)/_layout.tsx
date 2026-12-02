import { Stack } from "expo-router/stack";
import {
  useTabRootScreenOptions,
  useTabStackOptions,
} from "@/lib/stack-options";

export default function SettingsLayout() {
  return (
    <Stack screenOptions={useTabStackOptions()}>
      <Stack.Screen
        name="index"
        options={{ ...useTabRootScreenOptions(), title: "Settings" }}
      />
      <Stack.Screen name="account" options={{ title: "Account" }} />
      <Stack.Screen name="appearance" options={{ title: "Appearance" }} />
      <Stack.Screen name="agents" options={{ title: "AI agents" }} />
      {/* The page sets its title to the plugin's name. */}
      <Stack.Screen name="connections/[plugin]" options={{ title: "" }} />
    </Stack>
  );
}
