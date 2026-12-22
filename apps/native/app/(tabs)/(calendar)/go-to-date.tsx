import {
  currentDateAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { useNavigation } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";

export default function GoToDateScreen() {
  const navigation = useNavigation();
  const [date, setDate] = useAtom(currentDateAtom);
  const today = useAtomValue(todayPlainDateAtom);

  return (
    <View className="pb-2">
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Cancel"
          icon="xmark"
          onPress={() => navigation.goBack()}
        />
      </Stack.Toolbar>
      <DayPicker
        onChange={(picked) => {
          setDate(picked);
          navigation.goBack();
        }}
        today={today}
        value={date}
      />
    </View>
  );
}
