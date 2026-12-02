import { Stack } from "expo-router/stack";
import { useColor } from "@/hooks/use-color";
import {
  useShortSheetScreenOptions,
  useTabRootScreenOptions,
  useTabStackOptions,
} from "@/lib/stack-options";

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
    </Stack>
  );
}
