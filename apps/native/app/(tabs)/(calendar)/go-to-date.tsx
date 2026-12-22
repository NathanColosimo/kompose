import {
  currentDateAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { useRouter } from "expo-router";
import { useAtom, useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";
import { SheetBar } from "@/components/sheet-bar";

export default function GoToDateScreen() {
  const router = useRouter();
  const [date, setDate] = useAtom(currentDateAtom);
  const today = useAtomValue(todayPlainDateAtom);

  return (
    <View className="pb-2">
      <SheetBar closeLabel="Cancel" onClose={router.back} title="Go to date" />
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
