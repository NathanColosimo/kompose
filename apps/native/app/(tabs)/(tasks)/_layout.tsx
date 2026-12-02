import { Stack } from "expo-router/stack";
import { useWatchEditors } from "@/components/tasks/open-editor";
import {
  useTabRootScreenOptions,
  useTabStackOptions,
} from "@/lib/stack-options";

export default function TasksLayout() {
  // Here because every tab's layout is mounted for as long as the app is open.
  useWatchEditors();
  return (
    <Stack screenOptions={useTabStackOptions()}>
      <Stack.Screen
        name="index"
        options={{ ...useTabRootScreenOptions(), title: "Tasks" }}
      />
    </Stack>
  );
}
