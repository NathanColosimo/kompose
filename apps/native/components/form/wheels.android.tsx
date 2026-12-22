import { Picker } from "@expo/ui/community/picker";
import { DateTimePicker, Host } from "@expo/ui/jetpack-compose";
import { useLayoutEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useColorScheme } from "@/lib/color-scheme-context";
import { dateToPlainTime, plainTimeToDate } from "@/lib/time-format";
import type * as Ios from "./wheels";

/**
 * Material's clock face, not its time fields (`variant="input"`): built while
 * its drawer is closed, a field took the focus of the page that opened. It
 * has no earliest time: an event's end picked before its start is moved up to
 * it by the page.
 *
 * Compose draws the clock again, back at the hours, for each new
 * `initialDate`, and reports the time it draws as if it were picked. So a pick
 * keeps the date, and a report is a pick only if its time isn't shown already
 * and it comes from the clock drawn now: each has its own milliseconds.
 */
export const FormTimePicker: typeof Ios.FormTimePicker = ({
  onChange,
  value,
}) => {
  const { colorScheme } = useColorScheme();
  const shown = useRef(value);
  const [drawnFrom, setDrawnFrom] = useState(() => plainTimeToDate(value));
  useLayoutEffect(() => {
    if (!value.equals(shown.current)) {
      shown.current = value;
      setDrawnFrom((last) => {
        const next = plainTimeToDate(value);
        next.setMilliseconds((last.getMilliseconds() + 1) % 1000);
        return next;
      });
    }
  }, [value]);

  function reported(date: Date) {
    const time = dateToPlainTime(date);
    if (
      date.getMilliseconds() === drawnFrom.getMilliseconds() &&
      !time.equals(shown.current)
    ) {
      shown.current = time;
      onChange(time);
    }
  }

  return (
    <View className="items-center">
      <Host colorScheme={colorScheme} matchContents>
        <DateTimePicker
          displayedComponents="hourAndMinute"
          initialDate={drawnFrom.toISOString()}
          onDateSelected={(date) => date && reported(date)}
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
