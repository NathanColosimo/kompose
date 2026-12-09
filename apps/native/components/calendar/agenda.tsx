import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { monthWindows } from "@kompose/state/atoms/current-date";
import { eventReply } from "@kompose/state/google-event-guests";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import {
  createContext,
  isValidElement,
  use,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import type { FlatListProps, RefreshControlProps } from "react-native";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import type { AnimatedRef, SharedValue } from "react-native-reanimated";
import Animated, {
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Temporal } from "temporal-polyfill";
import { TabTitle, useHasWindowControls } from "@/components/tab-title";
import { BottomFade } from "@/components/ui/bottom-fade";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { MatchText } from "@/components/ui/match-text";
import { Text } from "@/components/ui/text";
import { useColorScheme } from "@/lib/color-scheme-context";
import { HOVER, usePaneSize } from "@/lib/layout";
import {
  formatDayLabel,
  formatPlainTime,
  formatShortDate,
} from "@/lib/time-format";
import type { AgendaRow } from "./agenda-rows";
import { AGENDA_PAGE_DAYS, agendaRows } from "./agenda-rows";
import type { BlockDetail } from "./calendar-blocks";
import {
  describeBlock,
  eventDetails,
  useEventSurface,
} from "./calendar-blocks";
import {
  taskDetails,
  useGoogleEventColors,
  WORKOUT_COLOR,
  workoutDetails,
} from "./day-column";
import type {
  DayItem,
  DaySegment,
  GoogleEventSource,
  ItemsByDay,
  PositionedWorkout,
} from "./day-items";
import { visibleMonthsTitle } from "./visible-months";

/** Room for "12:30 PM" at the largest text size the time takes. */
const TIME_WIDTH_PT = 68;
const MAX_TIME_TEXT_SCALE = 1.2;
/** The colour bar's column, as wide as a task's done circle. */
const MARK_WIDTH_PT = 26;
const ROW_MARGIN_PT = 16;
const ROW_GAP_PT = 10;

/**
 * The days the agenda lists: 30 from `start`, 30 more after them each time
 * `loadLater` is called and 30 more before them each time `loadEarlier`
 * is, until `start` changes or `startOver` is called. `windows` are the
 * months of those days, for `useGoogleEvents`.
 */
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

/**
 * A day's heading: "Today", "Tomorrow" or the weekday and date. With
 * `last`, the heading of a run of days with nothing on them, such as
 * "Dec 13 – Dec 31".
 */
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
  const spoken = (date: Temporal.PlainDate) =>
    date.toLocaleString(undefined, {
      day: "numeric",
      month: "long",
      weekday: "long",
    });
  return (
    <View
      accessibilityLabel={[
        isNamed ? formatDayLabel(day, today) : null,
        isRun ? `${spoken(day)} to ${spoken(last)}` : spoken(day),
        isEmpty ? "nothing planned" : null,
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityRole="header"
      accessible
      // A day's heading stays at the top while its items scroll under it;
      // the line marks its edge.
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

/**
 * One item of a day: its times on the left, then its colour bar (a task's
 * done circle goes there instead, as `mark`), its title and its details.
 */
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
  /** A done task's title, or a declined event's. */
  struck?: boolean;
  /** The start and, under it, the end; or "All day". */
  times: string[];
  title: string;
}) {
  const surface = useEventSurface(color);
  return (
    <View className="bg-background">
      <Pressable
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        className="flex-row py-2 active:opacity-60"
        onPress={onPress}
        style={{
          ...HOVER,
          gap: ROW_GAP_PT,
          paddingHorizontal: ROW_MARGIN_PT,
        }}
      >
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
            <MatchText isTitle search={search} text={title} />
          </Text>
          {details.length > 0 ? (
            <View className="flex-row flex-wrap items-center gap-x-3 gap-y-0.5">
              {details.map((detail) => (
                <View
                  className="max-w-full flex-row items-center gap-1"
                  key={detail.label}
                >
                  <Icon
                    as={detail.icon}
                    className="text-muted-foreground"
                    size={13}
                  />
                  <Text
                    className="text-muted-foreground shrink text-[13px]"
                    numberOfLines={1}
                  >
                    <MatchText search={search} text={detail.label} />
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </Pressable>
      {mark}
    </View>
  );
}

/** A timed item's part of the day: when it starts and, under it, ends. */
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
  /** The search the row was found by, whose words are tinted in it. */
  search?: string;
}) {
  const { source } = row.item;
  const { background } = useGoogleEventColors(source);
  const title = source.event.summary || "(No title)";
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

/**
 * A day's event, task or workout as a row of a list: the agenda's, and the
 * one under the Month view. It opens what its block on the grid opens.
 */
export function DayItemRow({
  onOpenEvent,
  onOpenTask,
  onOpenWorkout,
  onToggleTask,
  row,
}: {
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: TaskSelectDecoded) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  onToggleTask: (task: TaskSelectDecoded) => void;
  row: DayItem;
}) {
  const { isDarkColorScheme } = useColorScheme();
  if (row.type === "task" || row.type === "allDayTask") {
    const { task } = row.item;
    const details = taskDetails(task);
    const isDone = task.status === "done";
    return (
      <ItemRow
        accessibilityLabel={
          row.type === "task"
            ? describeBlock(task.title, row.item.start, row.item.end, details)
            : [
                task.title,
                "all day",
                ...details.map(({ label }) => label),
              ].join(", ")
        }
        details={details}
        // Over the row, not inside it, so the row and the circle are
        // each one thing to VoiceOver.
        mark={
          <Checkbox
            accessibilityLabel={`Done: ${task.title}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isDone }}
            checked={isDone}
            // 26 by 34pt. The slop makes the target 44pt.
            hitSlop={{ bottom: 5, left: 9, right: 9, top: 5 }}
            onCheckedChange={() => onToggleTask(task)}
            style={{
              left: ROW_MARGIN_PT + TIME_WIDTH_PT + ROW_GAP_PT,
              position: "absolute",
              top: 2,
            }}
          />
        }
        onPress={() => onOpenTask(task)}
        struck={isDone}
        times={row.type === "task" ? segmentTimes(row.item) : ["All day"]}
        title={task.title}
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

/** How far the agenda is scrolled, for its sticky headings. */
const AgendaScrollContext = createContext<SharedValue<number> | null>(null);

/**
 * Keeps a day's heading at the top while its rows scroll under it, until
 * the next heading pushes it off. The list gives it what React Native's
 * own sticky header gets. That one can leave a heading drawn where it was
 * before rows were added above it (as earlier days are) until the list
 * next scrolls: it drops the value that follows a layout change when the
 * scroll that kept the list's place reached it first. This one works its
 * place out again from the scroll offset whenever either changes.
 */
function StickyHeading({
  children,
  nextHeaderLayoutY,
  onLayout,
  ref,
}: ComponentProps<
  NonNullable<FlatListProps<AgendaRow>["StickyHeaderComponent"]>
>) {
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
        // The list measures its cell, the one child, through this.
        if (isValidElement<{ onLayout?: typeof onLayout }>(children)) {
          children.props.onLayout?.(event);
        }
      }}
      style={style}
    >
      {children}
    </Animated.View>
  );
}

interface AgendaProps {
  /** How many days before `start` are listed. */
  earlier: number;
  items: ItemsByDay;
  /** How many days from `start` on are listed. */
  later: number;
  /** For scrolling the list back to its top. */
  listRef: AnimatedRef<FlatList>;
  /** The list's end is near: list more days. */
  onLoadLater: () => void;
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: TaskSelectDecoded) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  /** Called with the first and last days that have a row on screen. */
  onShownDays: (first: Temporal.PlainDate, last: Temporal.PlainDate) => void;
  onToggleTask: (task: TaskSelectDecoded) => void;
  refreshControl: ReactElement<RefreshControlProps>;
  start: Temporal.PlainDate;
  today: Temporal.PlainDate;
}

/**
 * The days from `start` on as one list, and the `earlier` days before it
 * above them: under each day's heading its all-day items, then its events,
 * tasks and workouts in time order. A row opens what its block on the grid
 * opens. The screen's title is the month at the top of the list. Another
 * `start` shows its days in the same list, from the top: pull-to-refresh
 * stops firing on a list that takes another's place (React Native 0.88).
 */
/** The widest the agenda's list gets; a wider pane centres it. */
const AGENDA_MAX_WIDTH = 680;

export function Agenda({
  earlier,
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
  const rows = useMemo(
    () => agendaRows({ earlier, items, later, start, today }),
    [earlier, items, later, start, today]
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

  // A new `start`, or the earlier days going (Today, from among them),
  // puts `start` at the top. In a layout effect, so no frame shows the new
  // rows anywhere else.
  const topDay = earlier === 0 ? start.toString() : null;
  useLayoutEffect(() => {
    if (topDay) {
      listRef.current?.scrollToOffset({ animated: false, offset: 0 });
    }
  }, [listRef, topDay]);

  const scrollOffset = useScrollOffset(listRef);
  // A wide pane keeps the list a column, as a page of text is, centred.
  const hasWindowControls = useHasWindowControls();
  const sideRoom = Math.max(0, (usePaneSize().width - AGENDA_MAX_WIDTH) / 2);

  const renderRow = ({ item: row }: { item: AgendaRow }) => {
    if (row.type === "day") {
      return <DayHeading day={row.day} isEmpty={row.isEmpty} today={today} />;
    }
    if (row.type === "gap") {
      return <DayHeading day={row.day} isEmpty last={row.last} today={today} />;
    }
    return (
      <DayItemRow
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
      <TabTitle>
        {visibleMonthsTitle(
          Temporal.PlainYearMonth.from(topMonth).toPlainDate({ day: 1 }),
          1,
          undefined,
          // As the days' title (`CalendarTitle`).
          hasWindowControls ? "shortNoYear" : "long"
        )}
      </TabTitle>
      <FlatList
        contentContainerStyle={{
          paddingBottom: 24,
          paddingHorizontal: sideRoom,
        }}
        contentInsetAdjustmentBehavior="automatic"
        data={rows}
        keyExtractor={(row) => row.key}
        // The end is reached once for each height the list has, and days
        // with nothing on them add none: this lists the days after them.
        ListFooterComponent={
          <Pressable
            accessibilityRole="button"
            className="items-center py-4 active:opacity-60"
            onPress={onLoadLater}
          >
            <Text className="text-muted-foreground text-[15px]">
              Show later days
            </Text>
          </Pressable>
        }
        // Days added above the row at the top leave it where it is.
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        onEndReached={onLoadLater}
        onEndReachedThreshold={1}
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
