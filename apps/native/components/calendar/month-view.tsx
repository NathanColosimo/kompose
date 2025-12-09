import {
  currentDateAtom,
  monthWindows,
} from "@kompose/state/atoms/current-date";
import { eventReply } from "@kompose/state/google-event-guests";
import { taskTagSwatch } from "@kompose/state/tag-colors";
import * as Haptics from "expo-haptics";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useAtom } from "jotai";
import type { ComponentProps } from "react";
import { memo, useDeferredValue, useMemo, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import type {
  ExitAnimationsValues,
  LayoutAnimation,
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
import { EASE_OUT } from "@/lib/easing";
import {
  MAX_CALENDAR_TEXT_SCALE,
  useCalendarTextScale,
  useEventSurface,
} from "./calendar-blocks";
import { useGoogleEventColors } from "./day-column";
import type { GoogleEventSource, ItemsByDay } from "./day-items";
import { releasePage } from "./day-paging";
import {
  LANDED_PT,
  PAGE_ACTIVATION_PT,
  PAGE_VERTICAL_TOLERANCE_PT,
  SETTLE_SPRING,
} from "./day-strip";
import type { MonthStrip, WeekBar } from "./month-grid";
import {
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
const CELL_PADDING_PT = 4;
/** A week's row is inset this far from the screen's sides, and a bar from its day's. */
const ROW_INSET_PT = 2;
const CELL_INSET_PT = 1;
/** A bar's height and the gap under it, before the text scale. */
const BAR_PT = 14;
const BAR_GAP_PT = 2;
const BAR_RADIUS_PT = 3;
const PRESS_DELAY_MS = 100;
const HELD_TAP_MS = 60_000;
/** The month's way out to the day view: short, and the app's ease-out. */
const OPEN_DAY_MS = 200;
const OPEN_DAY_SCALE = 1.12;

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

/**
 * A day of the grid: its number. Its bars are drawn over its week's row,
 * and the grid's tap opens it; VoiceOver opens it from here.
 */
function DayCell({
  count,
  day,
  isOutside,
  isToday,
  onOpen,
  scale,
}: {
  /** How many events and tasks the day has. */
  count: number;
  day: Temporal.PlainDate;
  /** In the month before or after the page's own: dimmed. */
  isOutside: boolean;
  isToday: boolean;
  onOpen: (day: Temporal.PlainDate) => void;
  /** The calendar's text scale. */
  scale: number;
}) {
  return (
    <View
      accessibilityHint="Opens this day"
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
      accessible
      className={`flex-1 ${isOutside ? "opacity-40" : ""}`}
      onAccessibilityTap={() => onOpen(day)}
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

/** A share of a week's row, for a place or a width in days. */
function daysWide(days: number) {
  return `${(days * 100) / 7}%` as const;
}

/**
 * A week of the grid: its days, and over them its bars and each day's
 * "+N" for what has no bar (`weekBars`).
 */
function WeekRow({
  items,
  lines,
  month,
  onOpenDay,
  scale,
  todayKey,
  week,
}: {
  items: ItemsByDay;
  /** How many bars a cell has room for. */
  lines: number;
  month: Temporal.PlainYearMonth;
  onOpenDay: (day: Temporal.PlainDate) => void;
  scale: number;
  /** YYYY-MM-DD. */
  todayKey: string;
  week: Temporal.PlainDate[];
}) {
  const { bars, days } = weekBars(week, items, lines, month);
  const barHeight = BAR_PT * scale;
  const lineTop = (line: number) =>
    CELL_PADDING_PT +
    DAY_NUMBER_PT * scale +
    BAR_GAP_PT +
    line * (barHeight + BAR_GAP_PT);
  return (
    <View
      className="border-border flex-1 flex-row border-t"
      style={{ paddingHorizontal: ROW_INSET_PT }}
    >
      {week.map((day, column) => (
        <DayCell
          count={days[column]?.count ?? 0}
          day={day}
          isOutside={day.month !== month.month}
          isToday={day.toString() === todayKey}
          key={day.day}
          onOpen={onOpenDay}
          scale={scale}
        />
      ))}
      <View
        // The days say how much is on them: VoiceOver skips the bars.
        accessibilityElementsHidden
        className="absolute top-0 bottom-0"
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={{ left: ROW_INSET_PT, right: ROW_INSET_PT }}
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
            {bar.type === "task" ? (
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
      </View>
    </View>
  );
}

/**
 * One month: six weeks of days. Its props stay the same while the months
 * page, so a month already drawn isn't drawn again.
 */
const MonthPage = memo(function MonthPageInner({
  monthKey,
  ...row
}: Omit<ComponentProps<typeof WeekRow>, "month" | "week"> & {
  /** YYYY-MM. */
  monthKey: string;
}) {
  const month = Temporal.PlainYearMonth.from(monthKey);
  return (
    <>
      {monthGridWeeks(month, WEEK_START).map((week) => (
        <WeekRow key={week[0]?.toString()} month={month} week={week} {...row} />
      ))}
    </>
  );
});

/**
 * The calendar as a month: a grid of days, each with a bar for its first
 * events and scheduled tasks. A sideways drag pages through the months as
 * the day views page through days, with two months each side already
 * drawn. The month in view is `currentDateAtom`'s; a tap on a day opens it.
 */
export function MonthView({
  items,
  onOpenDay,
  today,
}: {
  items: ItemsByDay;
  onOpenDay: (day: Temporal.PlainDate) => void;
  today: Temporal.PlainDate;
}) {
  const [date, setDate] = useAtom(currentDateAtom);
  const month = date.toPlainYearMonth();
  const { height: windowHeight, width } = useWindowDimensions();
  const headerHeight = useHeaderHeight();
  // The grid runs under the tab bar, which the bottom inset is as tall as.
  const { bottom: tabBarHeight } = useSafeAreaInsets();
  const scale = useCalendarTextScale();
  const rowHeight =
    (windowHeight - headerHeight - WEEKDAY_ROW_PT - tabBarHeight) / MONTH_WEEKS;
  const lines = Math.floor(
    (rowHeight - CELL_PADDING_PT - DAY_NUMBER_PT * scale) /
      (BAR_PT * scale + BAR_GAP_PT)
  );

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
    // The month being left stays drawn with its neighbours until the strip
    // comes to rest on the new one.
    setDate((current) =>
      monthDate(current.toPlainYearMonth().add({ months }), today)
    );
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

  // The day under the finger, and whether it is lit. All on the UI thread:
  // a tap's day lights up in the frame the finger lifts, while React is
  // still drawing the day view.
  const dayWidth = (width - 2 * ROW_INSET_PT) / 7;
  const pressedColumn = useSharedValue(0);
  const pressedWeek = useSharedValue(0);
  const lit = useSharedValue(0);
  const litStyle = useAnimatedStyle(() => ({
    opacity: lit.get(),
    transform: [
      { translateX: ROW_INSET_PT + pressedColumn.get() * dayWidth },
      { translateY: pressedWeek.get() * rowHeight },
    ],
  }));
  const openPressedDay = (week: number, column: number) => {
    const day = monthGridWeeks(month, WEEK_START)[week]?.[column];
    if (day) {
      onOpenDay(day);
    }
  };
  const tap = useTapGesture({
    maxDistance: PAGE_ACTIVATION_PT,
    // A day opens however long it was held.
    maxDuration: HELD_TAP_MS,
    onActivate: () => {
      "worklet";
      lit.set(1);
      scheduleOnRN(openPressedDay, pressedWeek.get(), pressedColumn.get());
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
        Math.min(Math.floor(event.y / rowHeight), MONTH_WEEKS - 1)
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

  /**
   * How the month leaves for the day view built under it: it fades while
   * it grows about the day that was tapped (or its middle, for a view
   * chosen in the menu), so the day view comes in from that day.
   */
  const zoomIntoDay = (values: ExitAnimationsValues): LayoutAnimation => {
    "worklet";
    const timing = { duration: OPEN_DAY_MS, easing: EASE_OUT };
    // Under the app's ease-out a fade is over in two frames, a cut.
    const fade = { duration: OPEN_DAY_MS, easing: Easing.out(Easing.quad) };
    const middle = { x: values.currentWidth / 2, y: values.currentHeight / 2 };
    const from =
      lit.get() === 1
        ? {
            x: ROW_INSET_PT + (pressedColumn.get() + 0.5) * dayWidth,
            y: WEEKDAY_ROW_PT + (pressedWeek.get() + 0.5) * rowHeight,
          }
        : middle;
    // A scale is about the view's middle, so the view is also moved to
    // keep the tapped day where it is.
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
  const weekdays = monthGridWeeks(month, WEEK_START)[0] ?? [];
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
                    monthKey={page}
                    onOpenDay={onOpenDay}
                    scale={scale}
                    todayKey={todayKey}
                  />
                </View>
              );
            })}
          </Animated.View>
          <Animated.View
            className="bg-foreground/10 absolute top-0 left-0"
            pointerEvents="none"
            style={[{ height: rowHeight, width: dayWidth }, litStyle]}
          />
        </View>
      </GestureDetector>
    </Animated.View>
  );
}
