import { dayMetricsByDayAtom } from "@kompose/state/atoms/day-data";
import { dayMetricGroups } from "@kompose/state/day-metrics";
import { formatLongDay } from "@kompose/state/temporal-utils";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import Activity from "lucide-react-native/icons/activity";
import Beef from "lucide-react-native/icons/beef";
import Droplet from "lucide-react-native/icons/droplet";
import Flame from "lucide-react-native/icons/flame";
import Footprints from "lucide-react-native/icons/footprints";
import Moon from "lucide-react-native/icons/moon";
import Timer from "lucide-react-native/icons/timer";
import Utensils from "lucide-react-native/icons/utensils";
import Wheat from "lucide-react-native/icons/wheat";
import { ScrollView, View } from "react-native";
import { recoveryColor } from "@/components/calendar/day-column";
import { FormItem, FormSection } from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { BAR_ICONS } from "@/lib/bar-icons";
import { dayFromLink } from "@/lib/link-params";
import { useShortSheetScrollProps } from "@/lib/stack-options";

const ICONS = {
  Activity,
  Beef,
  Droplet,
  Flame,
  Footprints,
  Moon,
  Timer,
  Utensils,
  Wheat,
};

export default function DayNumbersScreen() {
  const day = dayFromLink(useLocalSearchParams<{ date?: string }>().date);
  const router = useRouter();
  const metricsByDay = useAtomValue(dayMetricsByDayAtom);
  // This sheet's title bar is solid, so the content starts under it: the
  // padding `useShortSheetScrollProps` adds for the bar isn't taken.
  const { contentContainerStyle, style } = useShortSheetScrollProps();
  const groups = dayMetricGroups(
    (day && metricsByDay.get(day.toString())) ?? {}
  );

  return (
    <>
      <ScrollView
        contentContainerClassName="gap-4 px-4 pt-2"
        contentContainerStyle={{
          paddingBottom: contentContainerStyle.paddingBottom,
        }}
        style={style}
      >
        {groups.map((group) => (
          <FormSection key={group[0]?.key}>
            {group.map(({ amount, goal, icon, key, label, unit, value }) => (
              <FormItem key={key}>
                <View
                  accessibilityLabel={`${label}, ${value}${goal === undefined ? "" : ` of ${goal}`}${unit ?? ""}`}
                  accessible
                  className="min-h-11 flex-row items-center gap-3 px-4 py-2"
                >
                  <View className="w-[18px] items-center">
                    {icon ? (
                      <Icon
                        as={ICONS[icon]}
                        className="text-muted-foreground"
                        size={18}
                      />
                    ) : (
                      <View
                        className={`size-2.5 rounded-full ${recoveryColor(amount)}`}
                      />
                    )}
                  </View>
                  <Text className="flex-1 text-[17px]">{label}</Text>
                  <Text className="font-sans-medium text-[17px]">
                    {value}
                    {goal === undefined && !unit ? null : (
                      <Text className="text-muted-foreground text-[17px]">
                        {goal === undefined ? "" : ` / ${goal}`}
                        {unit}
                      </Text>
                    )}
                  </Text>
                </View>
              </FormItem>
            ))}
          </FormSection>
        ))}
        {groups.length === 0 ? (
          <Text className="text-muted-foreground px-4 pt-6 text-center text-base">
            This day has no numbers.
          </Text>
        ) : null}
      </ScrollView>
      <Stack.Screen
        options={{
          title: day ? formatLongDay(day) : "Day numbers",
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Close"
          icon={BAR_ICONS.close}
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
    </>
  );
}
