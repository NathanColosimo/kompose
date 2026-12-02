import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { currentDateAtom } from "@kompose/state/atoms/current-date";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtom } from "jotai";
import { View } from "react-native";
import { useColor } from "@/hooks/use-color";
import { useColorScheme } from "@/lib/color-scheme-context";
import { dateToPlainDate, plainDateToDate } from "@/lib/time-format";

/**
 * The iOS calendar in a small sheet over the grid. Picking a day shows it
 * in the grid and closes the sheet.
 */
export default function GoToDateScreen() {
  const router = useRouter();
  const [date, setDate] = useAtom(currentDateAtom);
  const { colorScheme } = useColorScheme();
  const accentColor = useColor("foreground");

  return (
    <View className="px-2 pb-4">
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Cancel"
          icon="xmark"
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      <DateTimePicker
        accentColor={accentColor}
        display="inline"
        mode="date"
        onValueChange={(_event, picked) => {
          setDate(dateToPlainDate(picked));
          router.back();
        }}
        themeVariant={colorScheme}
        value={plainDateToDate(date)}
      />
    </View>
  );
}
