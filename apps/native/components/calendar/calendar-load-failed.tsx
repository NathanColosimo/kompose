import { monthWindows, timezoneAtom } from "@kompose/state/atoms/current-date";
import {
  googleCalendarsFailedAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { hasFailedToLoad } from "@kompose/state/failed-queries";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { useAtomValue } from "jotai";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Temporal } from "temporal-polyfill";
import { LoadFailed } from "@/components/ui/load-failed";

/**
 * What the calendar couldn't load and has none of to show, as in "events and
 * tasks"; empty when that's nothing.
 */
export function useFailedParts({
  count,
  failedMonths,
  first,
  isAgenda,
}: {
  /** The days on screen, from `first`. */
  count: number;
  failedMonths: string[];
  first: Temporal.PlainDate;
  isAgenda: boolean;
}) {
  const timeZone = useAtomValue(timezoneAtom);
  const calendarsFailed = useAtomValue(googleCalendarsFailedAtom);
  // A saved choice of calendars loads their events without the list.
  const hasCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom).length > 0;
  // The agenda lists every month it loads. The other views also load the
  // months beside the one they show, and one of those failing hides nothing.
  const eventsFailed = isAgenda
    ? failedMonths.length > 0
    : monthWindows(first, first.add({ days: count - 1 }), timeZone).some(
        ({ timeMin }) => failedMonths.includes(timeMin)
      );
  const tasksFailed = hasFailedToLoad(useTasksQuery());
  return [
    (hasCalendars ? eventsFailed : calendarsFailed) && "events",
    tasksFailed && "tasks",
  ]
    .filter(Boolean)
    .join(" and ");
}

/** Over the calendar, whose days look free without what's missing. */
export function CalendarLoadFailed({
  trayHeight,
  what,
}: {
  trayHeight: SharedValue<number>;
  what: string;
}) {
  const { bottom } = useSafeAreaInsets();
  const aboveTray = useAnimatedStyle(() => ({
    transform: [
      { translateY: withTiming(-trayHeight.get(), { duration: 180 }) },
    ],
  }));
  return what ? (
    <Animated.View
      className="absolute inset-x-4 items-center"
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(150)}
      pointerEvents="box-none"
      style={[{ bottom: bottom + 8 }, aboveTray]}
    >
      <LoadFailed
        className="border-border bg-card rounded-2xl border px-5 py-3 shadow-lg shadow-black/20"
        maxTextScale={1.3}
        what={what}
      />
    </Animated.View>
  ) : null;
}
