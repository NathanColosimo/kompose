import {
  currentDateAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { useNavigation } from "expo-router";
import { useAtom, useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";
import { SheetClose } from "@/components/sheet-close";

export default function GoToDateScreen() {
  const navigation = useNavigation();
  const [date, setDate] = useAtom(currentDateAtom);
  const today = useAtomValue(todayPlainDateAtom);

  return (
    <View className="pb-2">
      <SheetClose label="Cancel" />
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
