import {
  currentDateAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";

/**
 * A month of days in a small sheet over the grid, the day the calendar is
 * on chosen. Picking a day shows it in the grid and closes the sheet.
 */
export default function GoToDateScreen() {
  const router = useRouter();
  const [date, setDate] = useAtom(currentDateAtom);
  const today = useAtomValue(todayPlainDateAtom);

  return (
    <View className="pb-2">
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Cancel"
          icon="xmark"
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      <DayPicker
        onChange={(picked) => {
          setDate(picked);
          router.back();
        }}
        today={today}
        value={date}
      />
    </View>
  );
}
