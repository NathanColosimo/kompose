import { Picker } from "@expo/ui/community/picker";
import { DatePicker, Host } from "@expo/ui/swift-ui";
import { datePickerStyle } from "@expo/ui/swift-ui/modifiers";
import { View } from "react-native";
import type { Temporal } from "temporal-polyfill";
import { useColorScheme } from "@/lib/color-scheme-context";
import { dateToPlainTime, plainTimeToDate } from "@/lib/time-format";

/**
 * iOS wheels are 216pt tall. They sit at the leading edge of their host, so
 * the host gets the wheels' width and is centred in the row.
 */
const WHEEL_SLOT = { alignSelf: "center", height: 216, width: 300 } as const;

export function FormTimePicker({
  minimum,
  onChange,
  value,
}: {
  minimum?: Temporal.PlainTime;
  onChange: (value: Temporal.PlainTime) => void;
  value: Temporal.PlainTime;
}) {
  const { colorScheme } = useColorScheme();
  return (
    <View style={WHEEL_SLOT}>
      <Host colorScheme={colorScheme} ignoreSafeArea="all" style={{ flex: 1 }}>
        <DatePicker
          displayedComponents={["hourAndMinute"]}
          modifiers={[datePickerStyle("wheel")]}
          onDateChange={(date) => onChange(dateToPlainTime(date))}
          range={minimum ? { start: plainTimeToDate(minimum) } : undefined}
          selection={plainTimeToDate(value)}
        />
      </Host>
    </View>
  );
}

export function FormWheel<TValue extends string>({
  onChange,
  options,
  value,
}: {
  onChange: (value: TValue) => void;
  options: readonly { label: string; value: TValue }[];
  value: TValue;
}) {
  return (
    <View style={WHEEL_SLOT}>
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
}
