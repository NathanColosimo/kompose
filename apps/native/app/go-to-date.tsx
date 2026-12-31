import {
  currentDateAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";
import { BAR_ICONS } from "@/lib/bar-icons";

export default function GoToDateScreen() {
  const router = useRouter();
  const [date, setDate] = useAtom(currentDateAtom);
  const today = useAtomValue(todayPlainDateAtom);

  return (
    <View className="pb-2">
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Cancel"
          icon={BAR_ICONS.close}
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
