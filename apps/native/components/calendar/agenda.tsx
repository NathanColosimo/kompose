import type { Task } from "@kompose/api/routers/task/contract";
import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import type { AgendaRow } from "@kompose/state/agenda-rows";
import {
  AGENDA_PAGE_DAYS,
  agendaRows,
  itemKey,
} from "@kompose/state/agenda-rows";
import {
  monthWindows,
  nowZonedDateTimeAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import type {
  DayItem,
  DaySegment,
  GoogleEventSource,
  ItemsByDay,
  PositionedWorkout,
  TaskSegment,
} from "@kompose/state/day-items";
import { blockDetail } from "@kompose/state/task-blocks";
import { formatDayLabel } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import {
  cloneElement,
  createContext,
  use,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import type {
  FlatListProps,
  LayoutChangeEvent,
  RefreshControlProps,
} from "react-native";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import type { AnimatedRef, SharedValue } from "react-native-reanimated";
import Animated, {
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Temporal } from "temporal-polyfill";
import { TabTitle } from "@/components/tab-title";
import { BottomFade } from "@/components/ui/bottom-fade";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { MatchText } from "@/components/ui/match-text";
import { Text } from "@/components/ui/text";
import { useHeldPress } from "@/hooks/use-held-press";
import { useColorScheme } from "@/lib/color-scheme-context";
import { useWorkspaceRole } from "@/lib/layout";
import { SWIPE_IS_NO_PRESS } from "@/lib/swipe-is-no-press";
import {
  formatLongDay,
  formatPlainTime,
  formatShortDate,
} from "@/lib/time-format";
import type { BlockDetail } from "./calendar-blocks";
import {
  describeBlock,
  eventDetails,
  useEventSurface,
  useTaskMarkColor,
} from "./calendar-blocks";
import {
  BLOCK_STATE_ICONS,
  taskDetails,
  useGoogleEventColors,
  WORKOUT_COLOR,
  workoutDetails,
} from "./day-column";
import { visibleMonthsTitle } from "./visible-months";

/** Room for "12:30 PM" at the largest text size the time takes. */
const TIME_WIDTH_PT = 68;
const MAX_TIME_TEXT_SCALE = 1.2;
/** The colour bar's column, as wide as a task's done circle. */
const MARK_WIDTH_PT = 26;
const ROW_MARGIN_PT = 16;
const ROW_GAP_PT = 10;

export function useAgendaDays(start: Temporal.PlainDate, timeZone: string) {
  const from = start.toString();
  const fresh = { earlier: 0, from, later: AGENDA_PAGE_DAYS };
  const [loaded, setLoaded] = useState(fresh);
  const days = loaded.from === from ? loaded : fresh;
  const firstMonth = start
    .subtract({ days: days.earlier })
    .toPlainYearMonth()
    .toString();
  const lastMonth = start
    .add({ days: days.later - 1 })
    .toPlainYearMonth()
    .toString();
  // The same list while the days stay within the same months, so the
  // events aren't read again for each 30 days.
  const windows = useMemo(
    () =>
      monthWindows(
        Temporal.PlainYearMonth.from(firstMonth).toPlainDate({ day: 1 }),
        Temporal.PlainYearMonth.from(lastMonth).toPlainDate({ day: 1 }),
        timeZone
      ),
    [firstMonth, lastMonth, timeZone]
  );
  return {
    earlier: days.earlier,
    later: days.later,
    loadEarlier: () =>
      setLoaded({ ...days, earlier: days.earlier + AGENDA_PAGE_DAYS }),
    loadLater: () =>
      setLoaded({ ...days, later: days.later + AGENDA_PAGE_DAYS }),
    startOver: () => setLoaded(fresh),
    windows,
  };
}

/** With `last`, the heading of a run of days with nothing on them. */
export function DayHeading({
  day,
  isEmpty,
  last = day,
  today,
}: {
  day: Temporal.PlainDate;
  isEmpty: boolean;
  last?: Temporal.PlainDate;
  today: Temporal.PlainDate;
}) {
  const daysAway = today.until(day).days;
  const isRun = !last.equals(day);
  const isNamed = !isRun && daysAway >= -1 && daysAway <= 1;
  return (
    <View
      accessibilityLabel={[
        isNamed ? formatDayLabel(day, today) : null,
        isRun
          ? `${formatLongDay(day)} to ${formatLongDay(last)}`
          : formatLongDay(day),
        isEmpty ? "nothing planned" : null,
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityRole="header"
      accessible
      // Stays at the top while its items scroll under it; the line marks its edge.
      className="border-border bg-background flex-row items-baseline gap-1.5 px-4 pt-4 pb-1.5"
      style={{ borderBottomWidth: isEmpty ? 0 : StyleSheet.hairlineWidth }}
    >
      <Text
        className={`font-sans-medium text-[15px] ${daysAway === 0 ? "text-foreground" : "text-muted-foreground"}`}
      >
        {isRun
          ? `${formatShortDate(day)} – ${last.toLocaleString(undefined, {
              day: "numeric",
              month: "short",
              year: last.year === today.year ? undefined : "numeric",
            })}`
          : formatDayLabel(day, today)}
      </Text>
      {isNamed ? (
        <Text className="text-muted-foreground text-[13px]">
          {day.toLocaleString(undefined, {
            day: "numeric",
            month: "short",
            weekday: "short",
          })}
        </Text>
      ) : null}
      {isEmpty ? (
        <Text className="text-muted-foreground ml-auto text-[13px]">
          Nothing planned
        </Text>
      ) : null}
    </View>
  );
}

function ItemRow({
  accessibilityLabel,
  color,
  details,
  mark,
  onPress,
  search = "",
  struck = false,
  times,
  title,
}: {
  accessibilityLabel: string;
  /** The bar's colour; none for a row with a `mark`. */
  color?: string;
  details: BlockDetail[];
  mark?: ReactNode;
  onPress: () => void;
  /** The search the row was found by, whose words are tinted in it. */
  search?: string;
  struck?: boolean;
  /** The start and, under it, the end; "All day" or "No time"; or none, for no day. */
  times: string[];
  title: string;
}) {
  const surface = useEventSurface(color);
  const held = useHeldPress();
  return (
    <View className="bg-background" {...SWIPE_IS_NO_PRESS}>
      <Pressable
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        className={`flex-row py-2 ${held.isHeld ? "opacity-60" : "active:opacity-60"}`}
        onPress={() => {
          held.hold();
          onPress();
        }}
        style={{ gap: ROW_GAP_PT, paddingHorizontal: ROW_MARGIN_PT }}
      >
        {times.length > 0 ? (
          <View style={{ width: TIME_WIDTH_PT }}>
            {times.map((time, index) => (
              <Text
                className={`text-[13px] ${index === 0 ? "font-sans-medium text-foreground leading-[22px]" : "text-muted-foreground"}`}
                key={time}
                maxFontSizeMultiplier={MAX_TIME_TEXT_SCALE}
                numberOfLines={1}
              >
                {time}
              </Text>
            ))}
          </View>
        ) : null}
        <View className="items-center" style={{ width: MARK_WIDTH_PT }}>
          {mark ? null : (
            <View
              className="w-1 flex-1 rounded-full"
              style={{ backgroundColor: surface.bar }}
            />
          )}
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text
            className={`text-[17px] leading-[22px] ${struck ? "text-muted-foreground line-through" : ""}`}
            numberOfLines={2}
          >
            <MatchText search={search} text={title} />
          </Text>
          {details.length > 0 ? (
            <View className="flex-row flex-wrap items-center gap-x-3 gap-y-0.5">
              {details.map((detail) => {
                const tint = detail.danger
                  ? "text-destructive"
                  : "text-muted-foreground";
                return (
                  <View
                    className="max-w-full flex-row items-center gap-1"
                    // "0/1" can be a checklist's and the subtasks'.
                    key={detail.spoken ?? detail.label}
                  >
                    <Icon as={detail.icon} className={tint} size={13} />
                    <Text
                      className={`shrink text-[13px] ${tint}`}
                      numberOfLines={1}
                    >
                      <MatchText search={search} text={detail.label} />
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>
      </Pressable>
      {mark}
    </View>
  );
}

function segmentTimes({ segmentEnd, segmentStart }: DaySegment): string[] {
  const start = formatPlainTime(segmentStart.toPlainTime());
  const end = formatPlainTime(segmentEnd.toPlainTime());
  return segmentEnd.equals(segmentStart) ? [start] : [start, end];
}

export function EventRow({
  details: found,
  onOpen,
  row,
  search,
}: {
  /** In place of the event's usual details: what a search found it by. */
  details?: BlockDetail[];
  onOpen: (source: GoogleEventSource) => void;
  row: Extract<DayItem, { type: "allDay" | "event" }>;
  search?: string;
}) {
  const { source } = row.item;
  const { background } = useGoogleEventColors(source);
  const title = eventTitle(source.event);
  const details = found ?? eventDetails(source.event);
  return (
    <ItemRow
      accessibilityLabel={
        row.type === "event"
          ? describeBlock(title, row.item.start, row.item.end, details)
          : [title, "all day", ...details.map((detail) => detail.label)].join(
              ", "
            )
      }
      color={background}
      details={details}
      onPress={() => onOpen(source)}
      search={search}
      struck={eventReply(source.event) === "declined"}
      times={row.type === "event" ? segmentTimes(row.item) : ["All day"]}
      title={title}
    />
  );
}

export function TaskRow({
  onOpenTask,
  onToggleTask,
  task,
  times,
}: {
  onOpenTask: (task: Task) => void;
  onToggleTask: (task: Task) => void;
  task: Task;
  times: TaskSegment | null;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const now = useAtomValue(nowZonedDateTimeAtom);
  const subtasks = useAtomValue(subtaskFactsAtomFamily(task.id));
  const details: BlockDetail[] = [
    ...blockDetail(times?.block ?? null, now, BLOCK_STATE_ICONS),
    ...taskDetails(task, subtasks, today),
  ];
  const isDone = task.status === "done";
  const color = useTaskMarkColor(task);
  let timeLines: string[] = [];
  if (times) {
    timeLines = segmentTimes(times);
  } else if (task.startDate) {
    timeLines = ["No time"];
  }
  return (
    <ItemRow
      accessibilityLabel={
        times
          ? describeBlock(task.title, times.start, times.end, details)
          : [
              task.title,
              task.startDate ? "task, no time set" : null,
              ...details.map(({ label, spoken }) => spoken ?? label),
            ]
              .filter(Boolean)
              .join(", ")
      }
      details={details}
      // Over the row, not inside it, so the row and the circle are
      // each one thing to VoiceOver.
      mark={
        <Checkbox
          accessibilityLabel={`Done: ${task.title}`}
          // Finishing a parent with open subtasks asks first.
          asks={
            !isDone && subtasks !== undefined && subtasks.done < subtasks.total
          }
          checked={isDone}
          color={color}
          // 26 by 34pt. The slop makes the target 44pt.
          hitSlop={{ bottom: 5, left: 9, right: 9, top: 5 }}
          onCheckedChange={() => onToggleTask(task)}
          style={{
            left:
              ROW_MARGIN_PT +
              (timeLines.length > 0 ? TIME_WIDTH_PT + ROW_GAP_PT : 0),
            position: "absolute",
            top: 2,
          }}
        />
      }
      onPress={() => onOpenTask(task)}
      struck={isDone}
      times={timeLines}
      title={task.title}
    />
  );
}

export function DayItemRow({
  onOpenEvent,
  onOpenTask,
  onOpenWorkout,
  onToggleTask,
  row,
}: {
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: Task) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  onToggleTask: (task: Task) => void;
  row: DayItem;
}) {
  const { isDarkColorScheme } = useColorScheme();
  if (row.type === "task" || row.type === "allDayTask") {
    return (
      <TaskRow
        onOpenTask={onOpenTask}
        onToggleTask={onToggleTask}
        task={row.item.task}
        times={row.type === "task" ? row.item : null}
      />
    );
  }
  if (row.type === "workout") {
    const details = workoutDetails(row.item.details);
    const title = row.item.title || "Workout";
    return (
      <ItemRow
        accessibilityLabel={describeBlock(
          title,
          row.item.start,
          row.item.end,
          details
        )}
        color={isDarkColorScheme ? WORKOUT_COLOR.dark : WORKOUT_COLOR.light}
        details={details}
        onPress={() => onOpenWorkout(row.item)}
        times={segmentTimes(row.item)}
        title={title}
      />
    );
  }
  return <EventRow onOpen={onOpenEvent} row={row} />;
}

const AgendaScrollContext = createContext<SharedValue<number> | null>(null);

/**
 * In place of React Native's own sticky header, which can leave a heading
 * drawn where it was before rows were added above it, until the next scroll.
 */
function StickyHeading({
  children,
  nextHeaderLayoutY,
  onLayout,
  ref,
}: ComponentProps<
  NonNullable<FlatListProps<AgendaRow>["StickyHeaderComponent"]>
>) {
  // Typed as any node, but the list puts its own cell here, one per heading.
  const cell = children as ReactElement<{
    cellKey: string;
    index: number;
    onCellLayout?: (
      event: LayoutChangeEvent,
      cellKey: string,
      index: number
    ) => void;
  }>;
  const scrollOffset = use(AgendaScrollContext);
  const top = useSharedValue(0);
  const height = useSharedValue(0);
  const nextTop = useSharedValue(nextHeaderLayoutY ?? null);
  useImperativeHandle(ref, () => ({
    setNextHeaderY: (y: number) => nextTop.set(y),
  }));
  const style = useAnimatedStyle(() => {
    const next = nextTop.get();
    const scrolledPast = (scrollOffset?.get() ?? 0) - top.get();
    // No further than where the next heading's top meets its bottom.
    const room = next === null ? scrolledPast : next - height.get() - top.get();
    return {
      transform: [{ translateY: Math.max(Math.min(scrolledPast, room), 0) }],
    };
  });
  return (
    <Animated.View
      className="z-10"
      onLayout={(event) => {
        top.set(event.nativeEvent.layout.y);
        height.set(event.nativeEvent.layout.height);
        onLayout(event);
        // In place of the cell, which would report its place in this view: 0
        // for every heading. The list was then too tall by thousands of points
        // for a moment, and a fast flick past its real end froze the app.
        cell.props.onCellLayout?.(event, cell.props.cellKey, cell.props.index);
      }}
      style={style}
    >
      {cloneElement(cell, { onCellLayout: undefined })}
    </Animated.View>
  );
}

interface AgendaProps {
  /** How many days before `start` are listed. */
  earlier: number;
  /** Whether events of these days are still being read. */
  isLoading: boolean;
  items: ItemsByDay;
  /** How many days from `start` on are listed, once their events are in. */
  later: number;
  listRef: AnimatedRef<FlatList>;
  onLoadLater: () => void;
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: Task) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  onShownDays: (first: Temporal.PlainDate, last: Temporal.PlainDate) => void;
  onToggleTask: (task: Task) => void;
  refreshControl: ReactElement<RefreshControlProps>;
  start: Temporal.PlainDate;
  today: Temporal.PlainDate;
}

/**
 * Another `start` shows its days in this same list: pull-to-refresh stops
 * firing on a list that takes another's place (React Native 0.88).
 */
export function Agenda({
  earlier,
  isLoading,
  items,
  later,
  listRef,
  onLoadLater,
  onOpenEvent,
  onOpenTask,
  onOpenWorkout,
  onShownDays,
  onToggleTask,
  refreshControl,
  start,
  today,
}: AgendaProps) {
  const { bottom: bottomInset } = useSafeAreaInsets();
  // More days wait for their events: listed as empty, they were scrolled past
  // by the month, and filling up threw the list back.
  const [loadedLater, setLoadedLater] = useState(later);
  if (!isLoading && loadedLater !== later) {
    setLoadedLater(later);
  }
  const listed = Math.min(loadedLater, later);
  const rows = useMemo(
    () => agendaRows({ earlier, items, later: listed, start, today }),
    [earlier, items, listed, start, today]
  );
  const headings = useMemo(
    () =>
      rows.flatMap((row, index) =>
        row.type === "day" && !row.isEmpty ? [index] : []
      ),
    [rows]
  );
  // The month of the first row on screen (YYYY-MM).
  const [topMonth, setTopMonth] = useState(() =>
    start.toPlainYearMonth().toString()
  );
  const followTop = useCallback(
    ({ viewableItems }: { viewableItems: { item: AgendaRow }[] }) => {
      const top = viewableItems[0]?.item;
      const bottom = viewableItems.at(-1)?.item;
      if (top && bottom) {
        setTopMonth(top.day.toPlainYearMonth().toString());
        onShownDays(top.day, bottom.type === "gap" ? bottom.last : bottom.day);
      }
    },
    [onShownDays]
  );

  // In a layout effect, so no frame shows the new rows anywhere else.
  const topDay = earlier === 0 ? start.toString() : null;
  useLayoutEffect(() => {
    if (topDay) {
      listRef.current?.scrollToOffset({ animated: false, offset: 0 });
    }
  }, [listRef, topDay]);

  const scrollOffset = useScrollOffset(listRef);
  // The workspace's bar has the calendar's sidebar button and Today in the
  // title's place (`SidebarToggle`). A bar shows one set of left items, the
  // one set last, so a resize that set the title again replaced them.
  const hasTitle = useWorkspaceRole() !== "main";

  const renderRow = ({ item: row }: { item: AgendaRow }) => {
    if (row.type === "day") {
      return <DayHeading day={row.day} isEmpty={row.isEmpty} today={today} />;
    }
    if (row.type === "gap") {
      return <DayHeading day={row.day} isEmpty last={row.last} today={today} />;
    }
    return (
      <DayItemRow
        key={itemKey(row)}
        onOpenEvent={onOpenEvent}
        onOpenTask={onOpenTask}
        onOpenWorkout={onOpenWorkout}
        onToggleTask={onToggleTask}
        row={row}
      />
    );
  };

  return (
    <AgendaScrollContext value={scrollOffset}>
      {hasTitle ? (
        <TabTitle>
          {visibleMonthsTitle(
            Temporal.PlainYearMonth.from(topMonth).toPlainDate({ day: 1 }),
            1
          )}
        </TabTitle>
      ) : null}
      <FlatList
        contentContainerStyle={{ paddingBottom: 24 }}
        contentInsetAdjustmentBehavior="automatic"
        data={rows}
        keyExtractor={(row) => row.key}
        // The end is reached once for each height the list has, and days
        // with nothing on them add none: this lists the days after them.
        ListFooterComponent={
          isLoading ? (
            <ActivityIndicator
              accessibilityLabel="Loading later days"
              accessible
              className="py-4"
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              className="items-center py-4 active:opacity-60"
              onPress={onLoadLater}
            >
              <Text className="text-muted-foreground text-[15px]">
                Show later days
              </Text>
            </Pressable>
          )
        }
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        // Not while loading: the spinner can have another height than the
        // button, and at each new height the end is reached again. Months
        // with nothing on them would load one after the other, forever.
        onEndReached={isLoading ? undefined : onLoadLater}
        onEndReachedThreshold={2}
        onViewableItemsChanged={followTop}
        ref={listRef}
        refreshControl={refreshControl}
        renderItem={renderRow}
        StickyHeaderComponent={StickyHeading}
        stickyHeaderIndices={headings}
      />
      {/* The tab bar is as tall as the bottom inset. */}
      <BottomFade solid={bottomInset} />
    </AgendaScrollContext>
  );
}
