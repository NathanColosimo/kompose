import { Stack } from "expo-router/stack";
import { useColor } from "@/hooks/use-color";
import {
  useShortSheetScreenOptions,
  useTabRootScreenOptions,
  useTabStackOptions,
} from "@/lib/stack-options";

// The tab opens on the calendar. Without this it opens on the screen with
// the shortest name.
export const unstable_settings = { initialRouteName: "calendar" };

export default function CalendarLayout() {
  const backgroundColor = useColor("background");

  return (
    <Stack screenOptions={useTabStackOptions()}>
      <Stack.Screen
        name="calendar"
        options={{ ...useTabRootScreenOptions(), title: "Calendar" }}
      />
      <Stack.Screen
        name="go-to-date"
        options={{
          headerStyle: { backgroundColor },
          headerTransparent: false,
          presentation: "formSheet",
          sheetAllowedDetents: "fitToContents",
          sheetGrabberVisible: true,
          title: "Go to date",
        }}
      />
      <Stack.Screen
        name="day-numbers"
        options={{ ...useShortSheetScreenOptions(), headerTransparent: false }}
      />
      <Stack.Screen
        name="schedule-task"
        options={{ title: "Schedule a task" }}
      />
      {/* Fades in over the calendar with its field already in the bar, so
          the search opens in place. The field is the screen's own bar item
          (see the screen), not a native search bar: that one can't take the
          keyboard until about a quarter of a second after it is put in. */}
      <Stack.Screen
        name="search"
        options={{
          animation: "fade",
          headerBackVisible: false,
          headerTitle: "",
          title: "Search",
        }}
      />
    </Stack>
  );
}
