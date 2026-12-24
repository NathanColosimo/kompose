import { Stack } from "expo-router/stack";
import { TabFrame } from "@/components/tab-frame";
import {
  useShortSheetScreenOptions,
  useTabRootScreenOptions,
  useTabStackOptions,
} from "@/lib/stack-options";

// The tab opens on the calendar. Without this it opens on the screen with
// the shortest name.
export const unstable_settings = { initialRouteName: "calendar" };

export default function CalendarLayout() {
  const sheet = { ...useShortSheetScreenOptions(), headerTransparent: false };

  return (
    <TabFrame>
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
    </TabFrame>
  );
}
