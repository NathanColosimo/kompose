import { DateTimePicker } from "@expo/ui/jetpack-compose";
import { Check } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { VALUE_FILL } from "@/components/form/form";
import { ComposeHost } from "@/components/ui/compose-host";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { dateToPlainTime, plainTimeToDate } from "@/lib/time-format";
import { cn } from "@/lib/utils";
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
  const [shown, setShown] = useState(value);
  const [drawnFrom, setDrawnFrom] = useState(() => plainTimeToDate(value));
  // The page has another time than the clock, as when it moved a pick.
  if (!value.equals(shown)) {
    const next = plainTimeToDate(value);
    next.setMilliseconds((drawnFrom.getMilliseconds() + 1) % 1000);
    setShown(value);
    setDrawnFrom(next);
  }

  function reported(date: Date) {
    const time = dateToPlainTime(date);
    if (
      date.getMilliseconds() === drawnFrom.getMilliseconds() &&
      !time.equals(shown)
    ) {
      setShown(time);
      onChange(time);
    }
  }

  return (
    <View className="items-center">
      <ComposeHost matchContents>
        <DateTimePicker
          displayedComponents="hourAndMinute"
          initialDate={drawnFrom.toISOString()}
          onDateSelected={(date) => date && reported(date)}
        />
      </ComposeHost>
    </View>
  );
};

const ROW_PT = 44;
const LIST_PT = ROW_PT * 5;

/** Android has no wheel: a short list, open at the chosen row. */
export const FormWheel: typeof Ios.FormWheel = ({
  onChange,
  options,
  value,
}) => {
  const chosen = options.findIndex((option) => option.value === value);
  // The list goes to a value set elsewhere, and stays put for one picked in it.
  const [shown, setShown] = useState({ at: chosen, value });
  if (value !== shown.value) {
    setShown({ at: chosen, value });
  }
  return (
    <ScrollView
      contentOffset={{ x: 0, y: Math.max(0, (shown.at - 2) * ROW_PT) }}
      nestedScrollEnabled
      // In a closed row it would shrink to nothing, and Android would cut the
      // offset to that.
      style={{ flexShrink: 0, height: LIST_PT }}
    >
      {options.map((option, index) => (
        <Pressable
          accessibilityRole="radio"
          accessibilityState={{ checked: index === chosen }}
          className={cn(
            "mx-2 flex-row items-center justify-between rounded-xl px-3",
            index === chosen ? VALUE_FILL : "active:opacity-60"
          )}
          key={option.value}
          onPress={() => {
            setShown({ ...shown, value: option.value });
            onChange(option.value);
          }}
          style={{ height: ROW_PT }}
        >
          <Text className="text-[17px]">{option.label}</Text>
          {index === chosen ? <Icon as={Check} size={18} /> : null}
        </Pressable>
      ))}
    </ScrollView>
  );
};
