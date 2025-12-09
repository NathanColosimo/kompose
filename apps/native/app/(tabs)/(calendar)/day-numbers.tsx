import type { DayMetrics } from "@kompose/state/atoms/day-data";
import { dayMetricsByDayAtom } from "@kompose/state/atoms/day-data";
import { formatDuration } from "@kompose/state/temporal-utils";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import {
  Activity,
  Beef,
  Droplet,
  Flame,
  Footprints,
  Moon,
  Timer,
  Utensils,
  Wheat,
} from "lucide-react-native";
import { ScrollView, View } from "react-native";
import { Temporal } from "temporal-polyfill";
import { recoveryColor } from "@/components/calendar/day-column";
import { FormItem, FormSection } from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useShortSheetScrollProps } from "@/lib/stack-options";

const wholeNumber = (value: number) => Math.round(value).toLocaleString();

interface NumberRow {
  /** Null for recovery, which shows its coloured dot instead. */
  icon: LucideIcon | null;
  label: string;
  metric: keyof DayMetrics;
  /** The day's target for it, shown after it when the day has one. */
  target?: keyof DayMetrics;
  unit?: string;
  value: (value: number) => string;
}

/**
 * Every number a day can have, in the web's groups (its `day-details.tsx`):
 * how the body did, energy in and out, then what was eaten. A row shows
 * only when its number exists.
 */
const NUMBER_GROUPS: NumberRow[][] = [
  [
    {
      icon: null,
      label: "Recovery",
      metric: "recovery_score",
      value: (value) => `${Math.round(value)}%`,
    },
    {
      icon: Activity,
      label: "Strain",
      metric: "strain",
      value: (value) => value.toFixed(1),
    },
    {
      icon: Moon,
      label: "Sleep score",
      metric: "sleep_performance",
      value: (value) => `${Math.round(value)}%`,
    },
    {
      icon: Timer,
      label: "Time asleep",
      metric: "sleep_duration_min",
      value: formatDuration,
    },
  ],
  [
    {
      icon: Flame,
      label: "Calories burned",
      metric: "energy_burned_kcal",
      value: wholeNumber,
    },
    {
      icon: Utensils,
      label: "Calories eaten",
      metric: "energy_eaten_kcal",
      target: "energy_target_kcal",
      value: wholeNumber,
    },
    { icon: Footprints, label: "Steps", metric: "steps", value: wholeNumber },
  ],
  [
    {
      icon: Beef,
      label: "Protein",
      metric: "protein_g",
      target: "protein_target_g",
      unit: "g",
      value: wholeNumber,
    },
    {
      icon: Wheat,
      label: "Carbs",
      metric: "carbohydrates_g",
      target: "carbohydrates_target_g",
      unit: "g",
      value: wholeNumber,
    },
    {
      icon: Droplet,
      label: "Fat",
      metric: "fat_g",
      target: "fat_target_g",
      unit: "g",
      value: wholeNumber,
    },
  ],
];

/**
 * Every number of a day, opened as `/day-numbers?date=2026-12-02` by a tap
 * on the day's header: the header has room for a few. Read-only.
 */
export default function DayNumbersScreen() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const router = useRouter();
  const metrics = useAtomValue(dayMetricsByDayAtom).get(date) ?? {};
  // The sheet stops growing at most of the screen. In the calendar's stack
  // its content starts under the title bar, so the padding that
  // `useShortSheetScrollProps` adds for the bar isn't taken.
  const { contentContainerStyle, style } = useShortSheetScrollProps();
  const groups = NUMBER_GROUPS.map((group) =>
    group.flatMap((row) => {
      const amount = metrics[row.metric];
      const goal = row.target ? metrics[row.target] : undefined;
      return amount === undefined ? [] : [{ ...row, amount, goal }];
    })
  ).filter((group) => group.length > 0);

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
          <FormSection key={group[0]?.metric}>
            {group.map(({ amount, goal, icon, label, metric, unit, value }) => (
              <FormItem key={metric}>
                <View
                  accessibilityLabel={`${label}, ${value(amount)}${goal === undefined ? "" : ` of ${value(goal)}`}${unit ?? ""}`}
                  accessible
                  className="min-h-11 flex-row items-center gap-3 px-4 py-2"
                >
                  <View className="w-[18px] items-center">
                    {icon ? (
                      <Icon
                        as={icon}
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
                  {/* The number against its target: "1,850 / 2,000". */}
                  <Text className="font-sans-medium text-[17px]">
                    {value(amount)}
                    {goal === undefined && !unit ? null : (
                      <Text className="text-muted-foreground text-[17px]">
                        {goal === undefined ? "" : ` / ${value(goal)}`}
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
          title: Temporal.PlainDate.from(date).toLocaleString(undefined, {
            day: "numeric",
            month: "long",
            weekday: "long",
          }),
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Close"
          icon="xmark"
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
    </>
  );
}
