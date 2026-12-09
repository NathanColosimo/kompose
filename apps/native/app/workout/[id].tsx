import { pluginName } from "@kompose/plugins";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { workoutsAtom } from "@kompose/state/atoms/day-data";
import { formatDuration, formatEventWhen } from "@kompose/state/temporal-utils";
import { heartRateZones, workoutStats } from "@kompose/state/workout-stats";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import { ScrollView, View } from "react-native";
import { Temporal } from "temporal-polyfill";
import { FormSection, LeaveButton } from "@/components/form/form";
import { Text } from "@/components/ui/text";
import { useInspected, useIsInInspector } from "@/lib/layout";
import { useShortSheetScrollProps } from "@/lib/stack-options";

/** One number of a workout: the number, large, over what it is. */
function Stat({ name, value }: { name: string; value: string }) {
  return (
    <View
      accessibilityLabel={`${name}, ${value}`}
      accessible
      className="w-1/3 gap-0.5 px-4 py-3"
    >
      <Text
        adjustsFontSizeToFit
        className="font-sans-medium text-[20px]"
        numberOfLines={1}
      >
        {value}
      </Text>
      {/* "Calories burned" and "Elevation gain" are wider than a third of
          the row; they take a second line. */}
      <Text className="text-muted-foreground text-[12px]" numberOfLines={2}>
        {name}
      </Text>
    </View>
  );
}

/**
 * A workout's details, opened as `/workout/<id>` from its block on the
 * calendar: a sheet as tall as what the workout has. Its numbers are tiles,
 * three to a row, and its heart rate zones are bars, so a workout with
 * every number still fits the sheet, and one with two numbers is not a page
 * that is mostly empty. Workouts are read-only in Kompose.
 */
export default function WorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  useInspected(`workout-${id}`);
  const timeZone = useAtomValue(timezoneAtom);
  const scrollProps = useShortSheetScrollProps();
  const workout = useAtomValue(workoutsAtom).find(
    (candidate) => candidate.id === id
  );
  // In the inspector, closed as its other pages are (⌘W too).
  const close = useIsInInspector() ? (
    <LeaveButton onPress={() => router.back()} />
  ) : (
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.Button
        accessibilityLabel="Close"
        icon="xmark"
        onPress={() => router.back()}
      />
    </Stack.Toolbar>
  );
  if (!workout) {
    return (
      <>
        <ScrollView contentContainerClassName="px-4" {...scrollProps}>
          <Text className="text-muted-foreground py-6 text-center text-base">
            This workout is no longer here.
          </Text>
        </ScrollView>
        <Stack.Screen options={{ headerTitle: "Workout" }} />
        {close}
      </>
    );
  }
  const source = pluginName(workout.pluginId);
  const sourceNote = `From ${source}. Edit workouts in the ${source} app.`;
  const zones = heartRateZones(workout.details);
  const start = Temporal.Instant.from(workout.startAt);
  const end = Temporal.Instant.from(workout.endAt);
  const minutes = Math.round(start.until(end).total("minutes"));

  return (
    <>
      <ScrollView contentContainerClassName="gap-5 px-4" {...scrollProps}>
        <Text className="text-muted-foreground px-4 text-[15px]">
          {formatEventWhen(
            start.toZonedDateTimeISO(timeZone),
            end.toZonedDateTimeISO(timeZone)
          )}
        </Text>
        <FormSection footer={zones ? undefined : sourceNote}>
          <View className="flex-row flex-wrap py-1">
            <Stat name="Duration" value={formatDuration(minutes)} />
            {workoutStats(workout.details).map(({ key, name, value }) => (
              <Stat key={key} name={name} value={value} />
            ))}
          </View>
        </FormSection>
        {zones ? (
          <FormSection footer={sourceNote} title="Heart rate zones">
            <View className="gap-2.5 px-4 py-4">
              {zones.map(({ share, time, zone }) => (
                <View
                  accessibilityLabel={`Zone ${zone}, ${time}`}
                  accessible
                  className="flex-row items-center gap-3"
                  key={zone}
                >
                  <Text className="w-14 text-[13px]">Zone {zone}</Text>
                  <View className="bg-muted h-2 flex-1 overflow-hidden rounded-full">
                    <View
                      className="bg-foreground h-full rounded-full"
                      style={{ width: `${share * 100}%` }}
                    />
                  </View>
                  <Text className="text-muted-foreground w-14 text-right text-[13px]">
                    {time}
                  </Text>
                </View>
              ))}
            </View>
          </FormSection>
        ) : null}
      </ScrollView>
      {/* `headerTitle`: in the workspace's inspector it opens with a page's
          options, which leave the title blank. */}
      <Stack.Screen options={{ headerTitle: workout.title || "Workout" }} />
      {close}
    </>
  );
}
