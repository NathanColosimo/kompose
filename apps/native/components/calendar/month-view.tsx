import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import {
  currentDateAtom,
  monthWindows,
} from "@kompose/state/atoms/current-date";
import { eventReply } from "@kompose/state/google-event-guests";
import { taskTagSwatch } from "@kompose/state/tag-colors";
import * as Haptics from "expo-haptics";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useAtom, useStore } from "jotai";
import type { ComponentProps } from "react";
import { memo, useDeferredValue, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import type {
  ExitAnimationsValues,
  LayoutAnimation,
  SharedValue,
} from "react-native-reanimated";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { Temporal } from "temporal-polyfill";
import { Text } from "@/components/ui/text";
import { useIsWorkspace, usePaneSize } from "@/lib/layout";
import {
  MAX_CALENDAR_TEXT_SCALE,
  useCalendarTextScale,
  useEventSurface,
} from "./calendar-blocks";
import { useGoogleEventColors } from "./day-column";
import type {
  GoogleEventSource,
  ItemsByDay,
  PositionedWorkout,
} from "./day-items";
import { dayItemsInOrder } from "./day-items";
import { releasePage } from "./day-paging";
import {
  LANDED_PT,
  PAGE_ACTIVATION_PT,
  PAGE_VERTICAL_TOLERANCE_PT,
  SETTLE_SPRING,
} from "./day-strip";
import { MonthDayList } from "./month-day-list";
import type { MonthStrip, WeekBar } from "./month-grid";
import {
  barKey,
  jumpedMonthStrip,
  MONTH_WEEKS,
  monthDate,
  monthGridWeeks,
  monthStripSlots,
  monthsBetween,
  monthsToLoad,
  WEEK_START,
  weekBars,
} from "./month-grid";
import { visibleMonthsTitle } from "./visible-months";

/** The row of weekday names over the grid. */
const WEEKDAY_ROW_PT = 28;
/** A day's number, and the circle behind today's; as in a day header. */
const DAY_NUMBER_PT = 24;
/**
 * The most bars a phone's day shows before "+N", to keep its small cells
 * calm. A wide pane's day shows as many as it has room for.
 */
const PHONE_MAX_DAY_BARS = 3;
const CELL_PADDING_PT = 4;
/** A week's row is inset this far from the screen's sides, and a bar from its day's. */
const ROW_INSET_PT = 2;
const CELL_INSET_PT = 1;
/** A bar's height and the gap under it, before the text scale. */
const BAR_PT = 14;
const BAR_GAP_PT = 2;
const BAR_RADIUS_PT = 3;
/** A day's dots while its week is drawn small, and the room under its number for them. */
const DOT_PT = 5;
const DOTS_ROOM_PT = 12;
/** The day's list opens and closes over this long. */
const LIST_MS = 260;
/** Let go with the list dragged this far closed, or this fast, it closes. */
const LIST_CLOSE_PART = 0.4;
const LIST_CLOSE_PT_PER_S = 600;
const PRESS_DELAY_MS = 100;
const HELD_TAP_MS = 60_000;
/** The month's way out to the day view: short, and the app's ease-out. */
const OPEN_DAY_MS = 200;
const OPEN_DAY_SCALE = 1.12;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/**
 * The months the Month view reads events for: the month of `date`, the two
 * drawn on each side of it, as one list while `date` stays in its month.
 */
export function useMonthWindows(date: Temporal.PlainDate, timeZone: string) {
  const monthKey = date.toPlainYearMonth().toString();
  return useMemo(() => {
    const { first, last } = monthsToLoad(
      Temporal.PlainYearMonth.from(monthKey)
    );
    return monthWindows(
      first.toPlainDate({ day: 1 }),
      last.toPlainDate({ day: 1 }),
      timeZone
    );
  }, [monthKey, timeZone]);
}

/**
 * An event or task over its days of a week's row: a tint of its colour and
 * its title, cut with an ellipsis. Where the item begins it has its colour
 * as an edge and round corners; an end it runs on from is square.
 */
function Bar({
  color,
  continuesAfter,
  continuesBefore,
  done = false,
  height,
  title,
}: {
  color: string | undefined;
  continuesAfter: boolean;
  continuesBefore: boolean;
  /** A done task, or a declined event: faded and struck through, as its block is. */
  done?: boolean;
  height: number;
  title: string;
}) {
  const surface = useEventSurface(color);
  const startRadius = continuesBefore ? 0 : BAR_RADIUS_PT;
  const endRadius = continuesAfter ? 0 : BAR_RADIUS_PT;
  return (
    <View
      className={`flex-row overflow-hidden ${done ? "opacity-60" : ""}`}
      style={{
        backgroundColor: surface.fill,
        borderBottomLeftRadius: startRadius,
        borderBottomRightRadius: endRadius,
        borderTopLeftRadius: startRadius,
        borderTopRightRadius: endRadius,
        height,
      }}
    >
      {continuesBefore ? null : (
        <View style={{ backgroundColor: surface.bar, width: 2 }} />
      )}
      <Text
        className={`font-sans-medium text-foreground min-w-0 flex-1 pl-[3px] text-[10px] ${done ? "line-through" : ""}`}
        maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
        numberOfLines={1}
        // The system scales the line as it scales the text.
        style={{ lineHeight: BAR_PT }}
      >
        {title}
      </Text>
    </View>
  );
}

type BarEnds = Pick<WeekBar, "continuesAfter" | "continuesBefore">;

function EventBar({
  height,
  source,
  ...ends
}: BarEnds & { height: number; source: GoogleEventSource }) {
  const { background } = useGoogleEventColors(source);
  return (
    <Bar
      color={background}
      done={eventReply(source.event) === "declined"}
      height={height}
      title={source.event.summary || "(No title)"}
      {...ends}
    />
  );
}

/** A dot in an event's or a task's colour. */
function Dot({ color }: { color: string | undefined }) {
  const surface = useEventSurface(color);
  return (
    <View
      className="rounded-full"
      style={{ backgroundColor: surface.bar, height: DOT_PT, width: DOT_PT }}
    />
  );
}

function EventDot({ source }: { source: GoogleEventSource }) {
  const { background } = useGoogleEventColors(source);
  return <Dot color={background} />;
}

/** A day of the grid: its number. Its bars are drawn over its week's row. */
function DayNumber({
  day,
  isOutside,
  isToday,
  scale,
}: {
  day: Temporal.PlainDate;
  /** In the month before or after the page's own: dimmed. */
  isOutside: boolean;
  isToday: boolean;
  /** The calendar's text scale. */
  scale: number;
}) {
  return (
    <View
      // VoiceOver has the day's `DayFrame`.
      accessibilityElementsHidden
      className={`flex-1 ${isOutside ? "opacity-40" : ""}`}
      importantForAccessibility="no-hide-descendants"
      style={{ paddingTop: CELL_PADDING_PT }}
    >
      <View
        className={`items-center justify-center self-center rounded-full ${isToday ? "bg-primary" : ""}`}
        // The circle grows with its number.
        style={{
          height: DAY_NUMBER_PT * scale,
          minWidth: DAY_NUMBER_PT * scale,
        }}
      >
        <Text
          className={`font-sans-medium text-sm ${isToday ? "text-primary-foreground" : "text-foreground"}`}
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
        >
          {day.day}
        </Text>
      </View>
    </View>
  );
}

/**
 * What VoiceOver has for a day: nothing drawn, in the day's place. The
 * grid's own tap picks a day; VoiceOver picks it from here.
 */
function DayFrame({
  count,
  day,
  isSelected,
  isToday,
  onOpen,
  onPick,
}: {
  /** How many events and tasks the day has. */
  count: number;
  day: Temporal.PlainDate;
  /** Its list is open under the grid. */
  isSelected: boolean;
  isToday: boolean;
  onOpen: (day: Temporal.PlainDate) => void;
  onPick: (day: Temporal.PlainDate) => void;
}) {
  return (
    <View
      accessibilityHint={
        isSelected ? "Opens this day" : "Lists what is on this day"
      }
      accessibilityLabel={[
        isToday ? "Today" : null,
        day.toLocaleString(undefined, {
          day: "numeric",
          month: "long",
          weekday: "long",
        }),
        count === 0
          ? "nothing planned"
          : `${count} ${count === 1 ? "item" : "items"}`,
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessible
      className="flex-1"
      onAccessibilityTap={() => (isSelected ? onOpen(day) : onPick(day))}
    />
  );
}

/** A share of a week's row, for a place or a width in days. */
function daysWide(days: number) {
  return `${(days * 100) / 7}%` as const;
}

/**
 * A week of the grid: its days, and over them its bars and each day's
 * "+N" for what has no bar (`weekBars`).
 *
 * While a day's list is open under the grid (`open` goes from 0 to 1) the
 * weeks are drawn small: each moves up over the lower part of the one
 * before it, its bars fade, and a dot for each of a day's first items
 * shows under its number. Only transforms and opacity change, so the grid
 * follows a finger on the list without a layout.
 *
 * The row keeps its full height in the layout while it is drawn small, so
 * what VoiceOver has for each day (`DayFrame`) is in a layer of its own,
 * scaled to the height the week is drawn at. Laid out with the row, a
 * day's frame reached over the two weeks under it, and its middle, where
 * a double tap lands, was in another day.
 */
const WeekRow = memo(function WeekRowInner({
  index,
  items,
  lines,
  maxBars,
  monthKey,
  onOpenDay,
  onPickDay,
  open,
  rowHeight,
  scale,
  selectedKey,
  shrink,
  todayKey,
  weekKey,
}: {
  /** Which week of the page it is, from 0. */
  index: number;
  items: ItemsByDay;
  /** How many bars a cell has room for. */
  lines: number;
  /** The most bars a day shows before "+N". */
  maxBars: number;
  /** YYYY-MM. */
  monthKey: string;
  /** For VoiceOver's tap on the day whose list is open. */
  onOpenDay: (day: Temporal.PlainDate) => void;
  onPickDay: (day: Temporal.PlainDate) => void;
  /** How far the day's list is open, 0 to 1. */
  open: SharedValue<number>;
  /** A week's height in the layout, and as drawn while no list is open. */
  rowHeight: number;
  scale: number;
  /** The day whose list is open, if it is in this week (YYYY-MM-DD). */
  selectedKey: string | null;
  /** How much shorter a week is drawn while the list is open. */
  shrink: number;
  /** YYYY-MM-DD. */
  todayKey: string;
  /** The week's first day (YYYY-MM-DD). */
  weekKey: string;
}) {
  const month = Temporal.PlainYearMonth.from(monthKey);
  const first = Temporal.PlainDate.from(weekKey);
  const week = Array.from({ length: 7 }, (_, day) => first.add({ days: day }));
  const { bars, days } = weekBars(week, items, lines, maxBars, month);
  const barHeight = BAR_PT * scale;
  const underNumber = CELL_PADDING_PT + DAY_NUMBER_PT * scale;
  const lineTop = (line: number) =>
    underNumber + BAR_GAP_PT + line * (barHeight + BAR_GAP_PT);
  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -index * shrink * open.get() }],
  }));
  const barsStyle = useAnimatedStyle(() => ({ opacity: 1 - open.get() }));
  const dotsStyle = useAnimatedStyle(() => ({ opacity: open.get() }));
  const framesStyle = useAnimatedStyle(() => ({
    transform: [{ scaleY: 1 - (shrink / rowHeight) * open.get() }],
  }));
  return (
    <Animated.View
      // Its background covers the bars of the week it moves up over.
      className="border-border bg-background flex-1 flex-row border-t"
      style={[{ paddingHorizontal: ROW_INSET_PT }, rowStyle]}
    >
      {week.map((day) => (
        <DayNumber
          day={day}
          isOutside={day.month !== month.month}
          isToday={day.toString() === todayKey}
          key={day.day}
          scale={scale}
        />
      ))}
      <Animated.View
        className="absolute inset-y-0 flex-row"
        style={[
          { left: ROW_INSET_PT, right: ROW_INSET_PT, transformOrigin: "top" },
          framesStyle,
        ]}
      >
        {week.map((day, column) => (
          <DayFrame
            count={days[column]?.count ?? 0}
            day={day}
            isSelected={day.toString() === selectedKey}
            isToday={day.toString() === todayKey}
            key={day.day}
            onOpen={onOpenDay}
            onPick={onPickDay}
          />
        ))}
      </Animated.View>
      <Animated.View
        // The days say how much is on them: VoiceOver skips the bars.
        accessibilityElementsHidden
        className="absolute top-0 bottom-0"
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={[{ left: ROW_INSET_PT, right: ROW_INSET_PT }, barsStyle]}
      >
        {bars.map(({ bar, column, isOutside, key, line, ...ends }) => (
          <View
            className={`absolute ${isOutside ? "opacity-40" : ""}`}
            key={key}
            style={{
              left: daysWide(column),
              // A bar that runs on meets its next part.
              paddingLeft: ends.continuesBefore ? 0 : CELL_INSET_PT,
              paddingRight: ends.continuesAfter ? 0 : CELL_INSET_PT,
              top: lineTop(line),
              width: daysWide(ends.days),
            }}
          >
            {"task" in bar.item ? (
              <Bar
                color={taskTagSwatch(bar.item.task.tags)}
                done={bar.item.task.status === "done"}
                height={barHeight}
                title={bar.item.task.title}
                {...ends}
              />
            ) : (
              <EventBar height={barHeight} source={bar.item.source} {...ends} />
            )}
          </View>
        ))}
        {days.map(({ more, moreLine }, column) =>
          more > 0 ? (
            <Text
              className={`text-muted-foreground absolute pl-1.5 text-[10px] ${week[column]?.month === month.month ? "" : "opacity-40"}`}
              key={week[column]?.day}
              maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
              style={{
                left: daysWide(column),
                lineHeight: BAR_PT,
                top: lineTop(moreLine),
              }}
            >
              +{more}
            </Text>
          ) : null
        )}
      </Animated.View>
      <Animated.View
        accessibilityElementsHidden
        className="absolute flex-row"
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={[
          {
            left: ROW_INSET_PT,
            right: ROW_INSET_PT,
            top: underNumber + (DOTS_ROOM_PT - DOT_PT) / 2 - 1,
          },
          dotsStyle,
        ]}
      >
        {days.map(({ dots }, column) => (
          <View
            className={`flex-1 flex-row justify-center gap-[3px] ${week[column]?.month === month.month ? "" : "opacity-40"}`}
            key={week[column]?.day}
          >
            {dots.map((dot) =>
              "task" in dot.item ? (
                <Dot
                  color={taskTagSwatch(dot.item.task.tags)}
                  key={barKey(dot)}
                />
              ) : (
                <EventDot key={barKey(dot)} source={dot.item.source} />
              )
            )}
          </View>
        ))}
      </Animated.View>
    </Animated.View>
  );
});

/**
 * One month: six weeks of days. Its props stay the same while the months
 * page, so a month already drawn isn't drawn again.
 */
const MonthPage = memo(function MonthPageInner({
  monthKey,
  selectedKey,
  ...row
}: Omit<ComponentProps<typeof WeekRow>, "index" | "weekKey">) {
  const month = Temporal.PlainYearMonth.from(monthKey);
  return (
    <>
      {monthGridWeeks(month, WEEK_START).map((week, index) => (
        <WeekRow
          index={index}
          key={week[0]?.toString()}
          monthKey={monthKey}
          // Only its own week is drawn again when the day changes.
          selectedKey={
            week.some((day) => day.toString() === selectedKey)
              ? selectedKey
              : null
          }
          weekKey={week[0]?.toString() ?? ""}
          {...row}
        />
      ))}
    </>
  );
});

/**
 * The calendar as a month: a grid of days, each with a bar for its first
 * events and scheduled tasks. A sideways drag pages through the months as
 * the day views page through days, with two months each side already
 * drawn. The month in view is `currentDateAtom`'s.
 *
 * A tap on a day picks it: the day becomes the calendar's date, and its
 * events and tasks are listed under the grid, whose weeks are drawn small
 * to make the room (`WeekRow`). A tap on the picked day, or on the list's
 * heading, opens the day in the day view. A drag down on the heading or a
 * swipe to another month closes the list. On a phone it is open on today
 * when the view opens on this month, and on a date set from outside
 * (Today, a picked date); a workspace's wider grid starts closed.
 */
export function MonthView({
  items,
  onCreate,
  onOpenDay,
  onOpenEvent,
  onOpenTask,
  onOpenWorkout,
  onToggleTask,
  today,
}: {
  items: ItemsByDay;
  /** Offers a new event or task on a day. */
  onCreate: (day: Temporal.PlainDate) => void;
  onOpenDay: (day: Temporal.PlainDate) => void;
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: TaskSelectDecoded) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  onToggleTask: (task: TaskSelectDecoded) => void;
  today: Temporal.PlainDate;
}) {
  const store = useStore();
  const [date, setDate] = useAtom(currentDateAtom);
  const month = date.toPlainYearMonth();
  const { height: windowHeight, width } = usePaneSize();
  const headerHeight = useHeaderHeight();
  // The grid runs under the tab bar, which the bottom inset is as tall as.
  const { bottom: tabBarHeight } = useSafeAreaInsets();
  const scale = useCalendarTextScale();
  const gridHeight = windowHeight - headerHeight - WEEKDAY_ROW_PT;
  const rowHeight = (gridHeight - tabBarHeight) / MONTH_WEEKS;
  const lines = Math.floor(
    (rowHeight - CELL_PADDING_PT - DAY_NUMBER_PT * scale) /
      (BAR_PT * scale + BAR_GAP_PT)
  );
  const isWorkspace = useIsWorkspace();
  const maxBars = isWorkspace ? lines : PHONE_MAX_DAY_BARS;
  // A week while the day's list is open: the day's number and its dots.
  const smallRowHeight = CELL_PADDING_PT + DAY_NUMBER_PT * scale + DOTS_ROOM_PT;
  const shrink = rowHeight - smallRowHeight;

  // Whether the list of the calendar's date is open under the grid, and the
  // date that was decided for.
  // A wide pane has room for every day's bars, so the whole grid shows
  // until a day is tapped.
  const [list, setList] = useState(() => ({
    date,
    isOpen: !isWorkspace && month.equals(today.toPlainYearMonth()),
  }));
  let isListOpen = list.isOpen;
  if (!list.date.equals(date)) {
    // The date was set from outside (Today, a picked date): list that day.
    isListOpen = !isWorkspace;
    setList({ date, isOpen: isListOpen });
  }

  const [savedStrip, setStrip] = useState<MonthStrip>(() => ({
    center: month,
    month,
    origin: month,
  }));
  let strip = savedStrip;
  if (!strip.month.equals(month)) {
    strip = jumpedMonthStrip(strip, month);
    setStrip(strip);
  }
  const settled = useDeferredValue<MonthStrip | null>(strip, null);
  const inView = monthsBetween(strip.origin, strip.month);

  /** The slot at the strip's left edge; between slots while it moves. */
  const position = useSharedValue(0);
  /** The slot it rests at, or is sliding to. */
  const rest = useSharedValue(0);
  const dragStart = useSharedValue(0);

  const turnMonth = (months: number) => {
    Haptics.selectionAsync().catch(() => undefined);
    // From the store: a second swipe can come before this is drawn again.
    const next = monthDate(
      store.get(currentDateAtom).toPlainYearMonth().add({ months }),
      today
    );
    setDate(next);
    // Another month has the whole grid.
    setList({ date: next, isOpen: false });
    // The month being left stays drawn with its neighbours until the strip
    // comes to rest on the new one.
    setStrip((current) => ({
      ...current,
      center: current.month,
      month: current.month.add({ months }),
    }));
  };
  const comeToRest = () =>
    setStrip((current) =>
      current.center.equals(current.month)
        ? current
        : { ...current, center: current.month }
    );

  /** Slides `months` on from where the strip rests, starting at a drag's speed. */
  const slide = (months: number, monthsPerSecond: number) => {
    "worklet";
    const next = rest.get() + months;
    rest.set(next);
    position.set(
      withSpring(next, { ...SETTLE_SPRING, velocity: monthsPerSecond })
    );
    if (months !== 0) {
      scheduleOnRN(turnMonth, months);
    }
  };

  useAnimatedReaction(
    () => Math.abs(position.get() - rest.get()) * width < LANDED_PT,
    (landed, wasLanded) => {
      if (landed && !wasLanded) {
        scheduleOnRN(comeToRest);
      }
    }
  );

  const pan = usePanGesture({
    activeOffsetX: [-PAGE_ACTIVATION_PT, PAGE_ACTIVATION_PT],
    failOffsetY: [-PAGE_VERTICAL_TOLERANCE_PT, PAGE_VERTICAL_TOLERANCE_PT],
    onActivate: () => {
      "worklet";
      cancelAnimation(position);
      dragStart.set(position.get());
    },
    onDeactivate: (event) => {
      "worklet";
      slide(
        releasePage(position.get() - rest.get(), -event.velocityX),
        -event.velocityX / width
      );
    },
    onUpdate: (event) => {
      "worklet";
      // One month each way is as far as a single drag goes.
      const dragged = dragStart.get() - event.translationX / width;
      position.set(Math.min(Math.max(dragged, rest.get() - 1), rest.get() + 1));
    },
  });

  const stripStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -position.get() * width }],
  }));

  // The picked day's place in the grid, and how far its list is open. All
  // on the UI thread: a tapped day is marked and the list starts to open in
  // the frame the finger lifts, while React is still drawing the list.
  const weeks = monthGridWeeks(month, WEEK_START);
  const dateKey = date.toString();
  const dateWeek = weeks.findIndex((week) =>
    week.some((day) => day.toString() === dateKey)
  );
  const dateColumn =
    weeks[dateWeek]?.findIndex((day) => day.toString() === dateKey) ?? 0;
  const isPicked = isListOpen && dateWeek >= 0;
  const open = useSharedValue(isPicked ? 1 : 0);
  const chosenColumn = useSharedValue(dateColumn);
  const chosenWeek = useSharedValue(dateWeek);
  const isChosen = useSharedValue(isPicked);
  useEffect(() => {
    isChosen.set(isPicked);
    if (isPicked) {
      chosenColumn.set(dateColumn);
      chosenWeek.set(dateWeek);
    }
    open.set(
      withTiming(isPicked ? 1 : 0, { duration: LIST_MS, easing: EASE_OUT })
    );
  }, [
    chosenColumn,
    chosenWeek,
    dateColumn,
    dateWeek,
    isChosen,
    isPicked,
    open,
  ]);

  /**
   * A week's height, between whole and small as the list opens. A style
   * reads `open` itself, so it is worked out again as the list moves.
   */
  const rowHeightAt = (opened: number) => {
    "worklet";
    return rowHeight - shrink * opened;
  };
  const dayWidth = (width - 2 * ROW_INSET_PT) / 7;
  const chosenStyle = useAnimatedStyle(() => {
    const height = rowHeightAt(open.get());
    return {
      height,
      opacity: isChosen.get() ? 1 : 0,
      transform: [
        { translateX: ROW_INSET_PT + chosenColumn.get() * dayWidth },
        { translateY: chosenWeek.get() * height },
      ],
    };
  });

  // The day under the finger, lit while it is held.
  const pressedColumn = useSharedValue(0);
  const pressedWeek = useSharedValue(0);
  const lit = useSharedValue(0);
  const litStyle = useAnimatedStyle(() => {
    const height = rowHeightAt(open.get());
    return {
      height,
      opacity: lit.get(),
      transform: [
        { translateX: ROW_INSET_PT + pressedColumn.get() * dayWidth },
        { translateY: pressedWeek.get() * height },
      ],
    };
  });
  /**
   * Picks a day: it becomes the calendar's date, and its list opens. The
   * same function on every render, so a pick draws again only the weeks
   * whose picked day changed (`MonthPage`).
   */
  const pickDay = (day: Temporal.PlainDate) => {
    Haptics.selectionAsync().catch(() => undefined);
    setDate(day);
    setList({ date: day, isOpen: true });
  };
  /** A tap on the grid: the day that is picked already opens in the day view. */
  const pickPressedDay = (week: number, column: number) => {
    const day = weeks[week]?.[column];
    if (day && isListOpen && day.equals(date)) {
      onOpenDay(day);
    } else if (day) {
      pickDay(day);
    }
  };
  const closeList = () => setList({ date, isOpen: false });
  const tap = useTapGesture({
    maxDistance: PAGE_ACTIVATION_PT,
    // A day is picked however long it was held.
    maxDuration: HELD_TAP_MS,
    onActivate: () => {
      "worklet";
      // The picked day again: it opens, and stays lit over its mark until
      // the day view is drawn, so the tap has an answer in this frame.
      const opens =
        isChosen.get() &&
        chosenColumn.get() === pressedColumn.get() &&
        chosenWeek.get() === pressedWeek.get();
      lit.set(opens ? 1 : 0);
      chosenColumn.set(pressedColumn.get());
      chosenWeek.set(pressedWeek.get());
      isChosen.set(true);
      open.set(withTiming(1, { duration: LIST_MS, easing: EASE_OUT }));
      scheduleOnRN(pickPressedDay, pressedWeek.get(), pressedColumn.get());
    },
    onBegin: (event) => {
      "worklet";
      pressedColumn.set(
        Math.min(
          Math.max(Math.floor((event.x - ROW_INSET_PT) / dayWidth), 0),
          6
        )
      );
      // Under the last week is the room the tab bar is over.
      pressedWeek.set(
        Math.min(Math.floor(event.y / rowHeightAt(open.get())), MONTH_WEEKS - 1)
      );
      // A swipe starts on a day too: the day lights up before the finger
      // lifts only for a touch that stays.
      lit.set(withDelay(PRESS_DELAY_MS, withTiming(1, { duration: 0 })));
    },
    onFinalize: (event) => {
      "worklet";
      if (event.canceled) {
        lit.set(0);
      }
    },
  });
  const gesture = useCompetingGestures(pan, tap);

  // A drag down on the list's heading closes the list under the finger,
  // the weeks growing back as it goes.
  const dragDown = usePanGesture({
    activeOffsetY: PAGE_ACTIVATION_PT,
    failOffsetX: [-PAGE_VERTICAL_TOLERANCE_PT, PAGE_VERTICAL_TOLERANCE_PT],
    onDeactivate: (event) => {
      "worklet";
      const closes =
        1 - open.get() > LIST_CLOSE_PART ||
        event.velocityY > LIST_CLOSE_PT_PER_S;
      if (closes) {
        isChosen.set(false);
        scheduleOnRN(closeList);
      }
      open.set(
        withTiming(closes ? 0 : 1, { duration: LIST_MS, easing: EASE_OUT })
      );
    },
    onUpdate: (event) => {
      "worklet";
      open.set(
        Math.min(
          Math.max(1 - event.translationY / (MONTH_WEEKS * shrink), 0),
          1
        )
      );
    },
  });
  const listStyle = useAnimatedStyle(() => ({
    opacity: open.get(),
    transform: [{ translateY: MONTH_WEEKS * rowHeightAt(open.get()) }],
  }));

  /**
   * How the month leaves for the day view built under it: it fades while
   * it grows about the picked day (or its middle, for a view chosen in the
   * menu), so the day view comes in from that day.
   */
  const zoomIntoDay = (values: ExitAnimationsValues): LayoutAnimation => {
    "worklet";
    const timing = { duration: OPEN_DAY_MS, easing: EASE_OUT };
    // Under the app's ease-out a fade is over in two frames, a cut.
    const fade = { duration: OPEN_DAY_MS, easing: Easing.out(Easing.quad) };
    const middle = { x: values.currentWidth / 2, y: values.currentHeight / 2 };
    const from = isChosen.get()
      ? {
          x: ROW_INSET_PT + (chosenColumn.get() + 0.5) * dayWidth,
          y:
            WEEKDAY_ROW_PT + (chosenWeek.get() + 0.5) * rowHeightAt(open.get()),
        }
      : middle;
    // A scale is about the view's middle, so the view is also moved to
    // keep the picked day where it is.
    const grown = OPEN_DAY_SCALE - 1;
    return {
      animations: {
        opacity: withTiming(0, fade),
        transform: [
          { translateX: withTiming(grown * (middle.x - from.x), timing) },
          { translateY: withTiming(grown * (middle.y - from.y), timing) },
          { scale: withTiming(OPEN_DAY_SCALE, timing) },
        ],
      },
      initialValues: {
        opacity: 1,
        transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }],
      },
    };
  };

  const todayKey = today.toString();
  const weekdays = weeks[0] ?? [];
  return (
    // Over the day view, which stays built under it.
    <Animated.View className="bg-background flex-1" exiting={zoomIntoDay}>
      <View
        accessibilityActions={[
          { label: "Next month", name: "increment" },
          { label: "Previous month", name: "decrement" },
        ]}
        accessibilityLabel={visibleMonthsTitle(
          month.toPlainDate({ day: 1 }),
          1
        )}
        accessibilityRole="adjustable"
        accessible
        className="border-border flex-row items-center border-t"
        onAccessibilityAction={({ nativeEvent: { actionName } }) =>
          scheduleOnUI(slide, actionName === "increment" ? 1 : -1, 0)
        }
        style={{ height: WEEKDAY_ROW_PT, paddingHorizontal: ROW_INSET_PT }}
      >
        {weekdays.map((day) => (
          <Text
            className="text-muted-foreground flex-1 text-center text-[11px]"
            key={day.dayOfWeek}
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          >
            {day.toLocaleString(undefined, { weekday: "short" })}
          </Text>
        ))}
      </View>
      <View className="flex-1">
        <GestureDetector gesture={gesture}>
          <View className="flex-1 overflow-hidden">
            <Animated.View className="flex-1" style={stripStyle}>
              {monthStripSlots(strip, settled).map((slot) => {
                const page = strip.origin.add({ months: slot }).toString();
                return (
                  <View
                    // Months drawn ahead are off screen: VoiceOver skips them.
                    accessibilityElementsHidden={slot !== inView}
                    className="absolute top-0 bottom-0"
                    importantForAccessibility={
                      slot === inView ? "auto" : "no-hide-descendants"
                    }
                    key={page}
                    style={{
                      left: slot * width,
                      paddingBottom: tabBarHeight,
                      width,
                    }}
                  >
                    <MonthPage
                      items={items}
                      lines={lines}
                      maxBars={maxBars}
                      monthKey={page}
                      onOpenDay={onOpenDay}
                      onPickDay={pickDay}
                      open={open}
                      rowHeight={rowHeight}
                      scale={scale}
                      selectedKey={slot === inView && isPicked ? dateKey : null}
                      shrink={shrink}
                      todayKey={todayKey}
                    />
                  </View>
                );
              })}
              <Animated.View
                // The picked day, on its month's page: it leaves with the page.
                className="bg-foreground/10 absolute top-0 rounded-lg"
                pointerEvents="none"
                style={[{ left: inView * width, width: dayWidth }, chosenStyle]}
              />
            </Animated.View>
            <Animated.View
              className="bg-foreground/10 absolute top-0 left-0 rounded-lg"
              pointerEvents="none"
              style={[{ width: dayWidth }, litStyle]}
            />
          </View>
        </GestureDetector>
        <Animated.View
          accessibilityElementsHidden={!isPicked}
          className="border-border bg-background absolute top-0 right-0 left-0 border-t"
          importantForAccessibility={isPicked ? "auto" : "no-hide-descendants"}
          pointerEvents={isPicked ? "auto" : "none"}
          style={[
            { height: gridHeight - MONTH_WEEKS * smallRowHeight },
            listStyle,
          ]}
        >
          <MonthDayList
            bottomInset={tabBarHeight}
            day={date}
            dragDown={dragDown}
            onClose={closeList}
            onCreate={onCreate}
            onOpenDay={onOpenDay}
            onOpenEvent={onOpenEvent}
            onOpenTask={onOpenTask}
            onOpenWorkout={onOpenWorkout}
            onToggleTask={onToggleTask}
            rows={dayItemsInOrder(dateKey, items)}
            today={today}
          />
        </Animated.View>
      </View>
    </Animated.View>
  );
}
