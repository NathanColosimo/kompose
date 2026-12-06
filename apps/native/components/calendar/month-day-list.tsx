import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { ChevronRight, Plus } from "lucide-react-native";
import { Pressable, ScrollView, View } from "react-native";
import type { PanGesture } from "react-native-gesture-handler";
import { GestureDetector } from "react-native-gesture-handler";
import type { Temporal } from "temporal-polyfill";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { formatDayLabel } from "@/lib/time-format";
import { DayItemRow } from "./agenda";
import { itemKey } from "./agenda-rows";
import type {
  DayItem,
  GoogleEventSource,
  PositionedWorkout,
} from "./day-items";

/** A pull this far past the list's top closes it. */
const CLOSE_PULL_PT = 48;

/**
 * The Month view's list of one day, under its grid: the day's heading, then
 * its all-day items, events, tasks and workouts as the agenda lists them.
 * A row opens what it is. The heading opens the day in the day view, and
 * its + adds to the day. A drag down on the heading (`dragDown`), or a pull
 * past the list's top, closes the list.
 */
export function MonthDayList({
  bottomInset,
  day,
  dragDown,
  onClose,
  onCreate,
  onOpenDay,
  onOpenEvent,
  onOpenTask,
  onOpenWorkout,
  onToggleTask,
  rows,
  today,
}: {
  /** The tab bar's height, which the list scrolls under. */
  bottomInset: number;
  day: Temporal.PlainDate;
  dragDown: PanGesture;
  onClose: () => void;
  onCreate: (day: Temporal.PlainDate) => void;
  onOpenDay: (day: Temporal.PlainDate) => void;
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: TaskSelectDecoded) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  onToggleTask: (task: TaskSelectDecoded) => void;
  rows: DayItem[];
  today: Temporal.PlainDate;
}) {
  const daysAway = today.until(day).days;
  const spoken = day.toLocaleString(undefined, {
    day: "numeric",
    month: "long",
    weekday: "long",
  });
  return (
    <>
      <GestureDetector gesture={dragDown}>
        <View className="border-border flex-row items-center border-b pr-2 pl-4">
          <Pressable
            accessibilityHint="Opens this day"
            accessibilityLabel={[
              daysAway === 0 ? "Today" : null,
              spoken,
              rows.length === 0
                ? "nothing planned"
                : `${rows.length} ${rows.length === 1 ? "item" : "items"}`,
            ]
              .filter(Boolean)
              .join(", ")}
            accessibilityRole="button"
            className="min-w-0 flex-1 flex-row items-center gap-1.5 py-3 active:opacity-60"
            onPress={() => onOpenDay(day)}
          >
            <Text
              className="font-sans-medium text-foreground shrink text-[15px]"
              numberOfLines={1}
            >
              {formatDayLabel(day, today)}
            </Text>
            {Math.abs(daysAway) <= 1 ? (
              <Text className="text-muted-foreground text-[13px]">
                {day.toLocaleString(undefined, {
                  day: "numeric",
                  month: "short",
                  weekday: "short",
                })}
              </Text>
            ) : null}
            <Icon
              as={ChevronRight}
              className="text-muted-foreground"
              size={15}
            />
          </Pressable>
          <Pressable
            accessibilityLabel={`New event or task on ${spoken}`}
            accessibilityRole="button"
            className="size-11 items-center justify-center active:opacity-60"
            onPress={() => onCreate(day)}
          >
            <Icon as={Plus} className="text-foreground" size={20} />
          </Pressable>
        </View>
      </GestureDetector>
      <ScrollView
        contentContainerStyle={{ paddingBottom: bottomInset + 16 }}
        onScrollEndDrag={({ nativeEvent }) => {
          if (nativeEvent.contentOffset.y < -CLOSE_PULL_PT) {
            onClose();
          }
        }}
        scrollIndicatorInsets={{ bottom: bottomInset }}
      >
        {rows.length === 0 ? (
          <Text className="text-muted-foreground px-4 py-3 text-[15px]">
            Nothing planned
          </Text>
        ) : (
          rows.map((row) => (
            <DayItemRow
              key={itemKey(row)}
              onOpenEvent={onOpenEvent}
              onOpenTask={onOpenTask}
              onOpenWorkout={onOpenWorkout}
              onToggleTask={onToggleTask}
              row={row}
            />
          ))
        )}
      </ScrollView>
    </>
  );
}
