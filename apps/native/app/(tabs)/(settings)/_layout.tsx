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
    </Stack>
  );
}
