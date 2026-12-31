import type { Task } from "@kompose/api/routers/task/contract";
import { itemKey } from "@kompose/state/agenda-rows";
import type {
  DayItem,
  GoogleEventSource,
  PositionedWorkout,
  TaskSegment,
} from "@kompose/state/day-items";
import { formatDayLabel, formatLongDay } from "@kompose/state/temporal-utils";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import Plus from "lucide-react-native/icons/plus";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { PanGesture } from "react-native-gesture-handler";
import { GestureDetector } from "react-native-gesture-handler";
import type { Temporal } from "temporal-polyfill";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { formatShortDate, plural } from "@/lib/time-format";
import { DayHeading, DayHeadingDate, DayItemRow, TaskRow } from "./agenda";

const CLOSE_PULL_PT = 48;

export function describeMonthDay({
  count,
  day,
  hasFailed,
  isToday,
}: {
  count: number;
  day: Temporal.PlainDate;
  hasFailed: boolean;
  isToday: boolean;
}) {
  const date = formatLongDay(day);
  const emptyText = hasFailed ? "Not loaded" : "Nothing planned";
  const detail = count === 0 ? emptyText.toLowerCase() : plural(count, "item");
  return {
    date,
    emptyText,
    label: `${isToday ? "Today, " : ""}${date}, ${detail}`,
  };
}

export function MonthDayList({
  bottomInset,
  day,
  dragDown,
  hasDayFailed,
  hasFailed,
  onClose,
  onCreate,
  onOpenDay,
  onOpenEvent,
  onOpenTask,
  onOpenWorkout,
  onToggleTask,
  planned,
  plannedThrough,
  rows,
  today,
  undated,
}: {
  /** The tab bar's height, which the list scrolls under. */
  bottomInset: number;
  day: Temporal.PlainDate;
  dragDown: PanGesture;
  hasDayFailed: boolean;
  /** Something in the month's grid couldn't load. */
  hasFailed: boolean;
  onClose: () => void;
  onCreate: (day: Temporal.PlainDate) => void;
  onOpenDay: (day: Temporal.PlainDate) => void;
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: Task) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  onToggleTask: (task: Task, block: TaskSegment["block"]) => void;
  /** For a day with nothing: the next days with something, and their items. */
  planned: { day: Temporal.PlainDate; rows: DayItem[] }[];
  /** The last day `planned` could come from: the last one loaded. */
  plannedThrough: Temporal.PlainDate;
  rows: DayItem[];
  today: Temporal.PlainDate;
  undated: Task[];
}) {
  const daysAway = today.until(day).days;
  const { date, emptyText, label } = describeMonthDay({
    count: rows.length,
    day,
    hasFailed: hasDayFailed,
    isToday: daysAway === 0,
  });
  const itemRow = (row: DayItem) => (
    <DayItemRow
      key={itemKey(row)}
      onOpenEvent={onOpenEvent}
      onOpenTask={onOpenTask}
      onOpenWorkout={onOpenWorkout}
      onToggleTask={onToggleTask}
      row={row}
    />
  );
  return (
    <>
      <GestureDetector gesture={dragDown}>
        <View className="border-border flex-row items-center border-b pr-2 pl-4">
          <Pressable
            accessibilityHint="Opens this day"
            accessibilityLabel={label}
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
            {Math.abs(daysAway) <= 1 ? <DayHeadingDate day={day} /> : null}
            <Icon
              as={ChevronRight}
              className="text-muted-foreground"
              size={15}
            />
          </Pressable>
          {rows.length > 0 ? (
            <Pressable
              accessibilityLabel={`New event or task on ${date}`}
              accessibilityRole="button"
              className="size-11 items-center justify-center active:opacity-60"
              onPress={() => onCreate(day)}
            >
              <Icon as={Plus} className="text-foreground" size={20} />
            </Pressable>
          ) : (
            // The row under it has the day's one Add; this keeps the
            // heading's height.
            <View className="size-11" />
          )}
        </View>
      </GestureDetector>
      <ScrollView
        contentContainerStyle={{ paddingBottom: bottomInset + 16 }}
        // A day's own list, so a newly picked day starts at its top.
        key={day.toString()}
        keyboardShouldPersistTaps="handled"
        onScrollEndDrag={({ nativeEvent }) => {
          if (nativeEvent.contentOffset.y < -CLOSE_PULL_PT) {
            onClose();
          }
        }}
        scrollIndicatorInsets={{ bottom: bottomInset }}
      >
        {rows.length === 0 ? (
          <>
            <Pressable
              accessibilityHint="Adds an event or task on this day"
              accessibilityLabel={emptyText}
              accessibilityRole="button"
              className="flex-row items-center gap-3 px-4 py-3 active:opacity-60"
              onPress={() => onCreate(day)}
            >
              <Text className="text-muted-foreground flex-1 text-[15px]">
                {emptyText}
              </Text>
              <Text className="font-sans-medium text-primary text-[15px]">
                Add
              </Text>
            </Pressable>
            <View
              className="border-border"
              style={{ borderTopWidth: StyleSheet.hairlineWidth }}
            />
            {planned.length === 0 ? (
              <>
                {hasFailed ? null : (
                  <Text className="text-muted-foreground px-4 pt-4 text-[13px]">
                    Nothing else planned through{" "}
                    {formatShortDate(plannedThrough)}
                  </Text>
                )}
                {undated.length > 0 ? (
                  <Text
                    accessibilityRole="header"
                    className="font-sans-medium text-muted-foreground border-border px-4 pt-4 pb-1.5 text-[15px]"
                    style={{ borderBottomWidth: StyleSheet.hairlineWidth }}
                  >
                    No day yet
                  </Text>
                ) : null}
                {undated.map((task) => (
                  <TaskRow
                    key={task.id}
                    onOpenTask={onOpenTask}
                    onToggleTask={onToggleTask}
                    task={task}
                    times={null}
                  />
                ))}
              </>
            ) : (
              planned.map((next) => (
                <View key={next.day.toString()}>
                  <DayHeading day={next.day} isEmpty={false} today={today} />
                  {next.rows.map(itemRow)}
                </View>
              ))
            )}
          </>
        ) : (
          rows.map(itemRow)
        )}
      </ScrollView>
    </>
  );
}
