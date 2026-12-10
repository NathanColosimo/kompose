import { Stack } from "expo-router/stack";
import { useTabStackOptions } from "@/lib/stack-options";

export default function TasksLayout() {
  return (
    <Stack screenOptions={useTabStackOptions()}>
      <Stack.Screen name="index" options={{ title: "Tasks" }} />
    </Stack>
  );
}
