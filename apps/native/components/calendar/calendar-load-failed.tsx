import type { SharedValue } from "react-native-reanimated";
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MAX_TRAY_TEXT_SCALE } from "@/components/calendar/task-tray";
import { LoadFailed } from "@/components/ui/load-failed";

/** Over the calendar, whose days look free without what's missing. */
export function CalendarLoadFailed({
  events,
  tasks,
  trayHeight,
}: {
  events: boolean;
  tasks: boolean;
  trayHeight: SharedValue<number>;
}) {
  const { bottom } = useSafeAreaInsets();
  const aboveTray = useAnimatedStyle(() => ({
    transform: [
      { translateY: withTiming(-trayHeight.get(), { duration: 180 }) },
    ],
  }));
  return events || tasks ? (
    <Animated.View
      className="absolute inset-x-4 items-center"
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(150)}
      pointerEvents="box-none"
      style={[{ bottom: bottom + 8 }, aboveTray]}
    >
      <LoadFailed
        className="border-border bg-card rounded-2xl border px-5 py-3 shadow-lg shadow-black/20"
        events={events}
        maxTextScale={MAX_TRAY_TEXT_SCALE}
        tasks={tasks}
      />
    </Animated.View>
  ) : null;
}
