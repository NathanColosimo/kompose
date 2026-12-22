import { Picker } from "@expo/ui/community/picker";
import { DateTimePicker, Host } from "@expo/ui/jetpack-compose";
import { View } from "react-native";
import { useColorScheme } from "@/lib/color-scheme-context";
import { dateToPlainTime, plainTimeToDate } from "@/lib/time-format";
import type * as Ios from "./wheels";

/**
 * Material's clock face, not its time fields (`variant="input"`): built while
 * its drawer is closed, a field took the focus of the page that opened. It
 * has no earliest time; a page won't save an end before its start.
 */
export const FormTimePicker: typeof Ios.FormTimePicker = ({
  onChange,
  value,
}) => {
  const { colorScheme } = useColorScheme();
  return (
    <View className="items-center">
      <Host colorScheme={colorScheme} matchContents>
        <DateTimePicker
          displayedComponents="hourAndMinute"
          initialDate={plainTimeToDate(value).toISOString()}
          onDateSelected={(date) => date && onChange(dateToPlainTime(date))}
        />
      </Host>
    </View>
  );
};

/** Android has no wheel: a field that opens a menu. */
export const FormWheel: typeof Ios.FormWheel = ({
  onChange,
  options,
  value,
}) => (
  <View className="px-4 pb-3">
    <Picker onValueChange={onChange} selectedValue={value}>
      {options.map((option) => (
        <Picker.Item
          key={option.value}
          label={option.label}
          value={option.value}
        />
      ))}
    </Picker>
  </View>
);
