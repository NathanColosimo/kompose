import { Stack } from "expo-router/stack";
import {
  useTabRootScreenOptions,
  useTabStackOptions,
} from "@/lib/stack-options";

export default function CalendarLayout() {
  return (
    <Stack screenOptions={useTabStackOptions()}>
      <Stack.Screen
        name="index"
        options={{ ...useTabRootScreenOptions(), title: "Calendar" }}
      />
    </Stack>
  );
}
