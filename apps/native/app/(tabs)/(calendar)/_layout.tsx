import { Stack } from "expo-router/stack";
import {
  useShortSheetScreenOptions,
  useTabRootScreenOptions,
  useTabStackOptions,
} from "@/lib/stack-options";

export default function CalendarLayout() {
  const sheet = { ...useShortSheetScreenOptions(), headerTransparent: false };

  return (
    <Stack screenOptions={useTabStackOptions()}>
      <Stack.Screen
        name="calendar"
        options={{ ...useTabRootScreenOptions(), title: "Calendar" }}
      />
      <Stack.Screen
        name="go-to-date"
        options={{ ...sheet, title: "Go to date" }}
      />
      <Stack.Screen name="day-numbers" options={sheet} />
    </Stack>
  );
}
