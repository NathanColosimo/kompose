import { pluginName } from "@kompose/plugins";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { workoutsAtom } from "@kompose/state/atoms/day-data";
import { formatEventWhen } from "@kompose/state/temporal-utils";
import { heartRateZones, workoutStats } from "@kompose/state/workout-stats";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import { ScrollView } from "react-native";
import { Temporal } from "temporal-polyfill";
import { FormItem, FormRow, FormSection } from "@/components/form/form";
import { Text } from "@/components/ui/text";
import { useShortSheetScrollProps } from "@/lib/stack-options";

/** A value at the end of a row, in the quieter text. */
function Value({ children }: { children: string }) {
  return (
    <Text className="text-muted-foreground pr-1 text-[15px]">{children}</Text>
  );
}

/**
 * A workout's details, opened as `/workout/<id>` from its block on the
 * calendar. Workouts are read-only in Kompose.
 */
export default function WorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const timeZone = useAtomValue(timezoneAtom);
  const workout = useAtomValue(workoutsAtom).find(
    (candidate) => candidate.id === id
  );
  const source = workout ? pluginName(workout.pluginId) : null;
  const zones = workout ? heartRateZones(workout.details) : null;
  const zoned = (instant: string) =>
    Temporal.Instant.from(instant).toZonedDateTimeISO(timeZone);

  return (
    <>
      <ScrollView
        contentContainerClassName="gap-2 px-4"
        {...useShortSheetScrollProps()}
      >
        {workout ? (
          <>
            <FormSection>
              <FormItem className="min-h-[52px] justify-center px-4 py-2">
                <Text className="text-base">
                  {formatEventWhen(
                    zoned(workout.startAt),
                    zoned(workout.endAt)
                  )}
                </Text>
              </FormItem>
              {workoutStats(workout.details).map(({ key, name, value }) => (
                <FormRow
                  key={key}
                  label={name}
                  trailing={<Value>{value}</Value>}
                />
              ))}
            </FormSection>
            {zones ? (
              <FormSection title="Heart rate zones">
                {zones.map(({ time, zone }) => (
                  <FormRow
                    key={zone}
                    label={`Zone ${zone}`}
                    trailing={<Value>{time}</Value>}
                  />
                ))}
              </FormSection>
            ) : null}
            <Text className="text-muted-foreground px-4 text-sm">
              From {source}. Edit workouts in the {source} app.
            </Text>
          </>
        ) : (
          <Text className="text-muted-foreground px-4 pt-6 text-center text-base">
            This workout is no longer here.
          </Text>
        )}
      </ScrollView>
      <Stack.Screen options={{ title: workout?.title || "Workout" }} />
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
