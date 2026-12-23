import type { Task } from "@kompose/api/routers/task/contract";
import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import { itemKey } from "@kompose/state/agenda-rows";
import {
  currentDateAtom,
  monthWindows,
} from "@kompose/state/atoms/current-date";
import type {
  GoogleEventSource,
  ItemsByDay,
  PositionedWorkout,
} from "@kompose/state/day-items";
import { dayItemsInOrder } from "@kompose/state/day-items";
import type { WeekBar } from "@kompose/state/month-grid";
import {
  MONTH_WEEKS,
  monthDate,
  monthGridWeeks,
  nextPlannedDays,
  weekBars,
} from "@kompose/state/month-grid";
import { slotTasks } from "@kompose/state/slot-tasks";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useAtom, useStore } from "jotai";
import type { ComponentProps } from "react";
import {
  memo,
  startTransition,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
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
import { EASE_OUT } from "@/lib/easing";
import { selectionHaptic } from "@/lib/haptics";
import { usePaneSize } from "@/lib/layout";
import { formatLongDay, plural } from "@/lib/time-format";
import {
  MAX_CALENDAR_TEXT_SCALE,
  TASK_MARK_PT,
  TaskMark,
  taskMarkSwatch,
  useCalendarTextScale,
  useEventSurface,
} from "./calendar-blocks";
import { useGoogleEventColors } from "./day-column";
import { releasePage } from "./day-paging";
import {
  LANDED_PT,
  PAGE_ACTIVATION_PT,
  PAGE_VERTICAL_TOLERANCE_PT,
  SETTLE_SPRING,
} from "./day-strip";
import { MonthDayList } from "./month-day-list";
import type { MonthStrip } from "./month-grid";
import {
  jumpedMonthStrip,
  lastLoadedDay,
  monthStripSlots,
  monthsBetween,
  monthsToLoad,
  withNextMonth,
} from "./month-grid";
import { visibleMonthsTitle } from "./visible-months";

const WEEKDAY_ROW_PT = 28;
const DAY_NUMBER_PT = 24;
const CELL_PADDING_PT = 4;
const ROW_INSET_PT = 2;
const CELL_INSET_PT = 1;
/** A bar's height and the gap under it, before the text scale. */
const BAR_PT = 14;
const BAR_GAP_PT = 2;
const BAR_RADIUS_PT = 3;
/** The room a "+12" takes beside the day's number, before the text scale. */
const MORE_PT = 26;
const DOT_PT = 5;
const DOTS_ROOM_PT = 12;
/**
 * From this wide, the weeks have room for their bars, and the day's list
 * starts closed.
 */
const WIDE_MONTH_PT = 600;
const LIST_MS = 260;
/** Let go with the list dragged this far closed, or this fast, it closes. */
const LIST_CLOSE_PART = 0.4;
const LIST_CLOSE_PT_PER_S = 600;
const PRESS_DELAY_MS = 100;
const HELD_TAP_MS = 60_000;
/** The most days after an empty one its list shows. */
const NEXT_DAYS = 3;
/** The most tasks with no day an empty day lists, with nothing after it. */
const UNDATED_TASKS = 5;
const OPEN_DAY_MS = 200;
const OPEN_DAY_SCALE = 1.12;

/** The same list while `date` stays in its month. */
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

interface BarPlace
  extends Pick<WeekBar, "continuesAfter" | "continuesBefore" | "isOutside"> {
  height: number;
  left: number;
  top: number;
  width: number;
}

/**
 * One Text per item, with no views around it: an iPad's month can hold 378
 * items, and the extra views were most of their cost.
 */
function Bar({
  color,
  place: { continuesAfter, continuesBefore, isOutside, ...frame },
  struck,
  task = false,
  title,
}: {
  color: string | undefined;
  place: BarPlace;
  struck: boolean;
  task?: boolean;
  title: string;
}) {
  const surface = useEventSurface(color);
  const startRadius = continuesBefore ? 0 : BAR_RADIUS_PT;
  const endRadius = continuesAfter ? 0 : BAR_RADIUS_PT;
  const opacity = (isOutside ? 0.4 : 1) * (struck ? 0.6 : 1);
  return (
    <>
      <Text
        className={`font-sans-medium text-foreground absolute text-[10px] ${task ? "pl-3" : "pl-[3px]"} ${struck ? "line-through" : ""}`}
        maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
        numberOfLines={1}
        style={{
          ...frame,
          backgroundColor: surface.fill,
          borderBottomLeftRadius: startRadius,
          borderBottomRightRadius: endRadius,
          borderColor: surface.bar,
          borderLeftWidth: continuesBefore || task ? 0 : 2,
          borderTopLeftRadius: startRadius,
          borderTopRightRadius: endRadius,
          // The system scales the line as it scales the text.
          lineHeight: BAR_PT,
          opacity,
        }}
      >
        {title}
      </Text>
      {task ? (
        <TaskMark
          color={surface.bar}
          done={struck}
          style={{
            left: frame.left + 2,
            opacity,
            position: "absolute",
            top: frame.top + (frame.height - TASK_MARK_PT) / 2,
          }}
        />
      ) : null}
    </>
  );
}

function EventBar({
  place,
  source,
}: {
  place: BarPlace;
  source: GoogleEventSource;
}) {
  const { background } = useGoogleEventColors(source);
  return (
    <Bar
      color={background}
      place={place}
      struck={eventReply(source.event) === "declined"}
      title={eventTitle(source.event)}
    />
  );
}

function Dot({
  color,
  task = false,
}: {
  color: string | undefined;
  task?: boolean;
}) {
  const surface = useEventSurface(color);
  return (
    <View
      className={task ? "rounded-[1px]" : "rounded-full"}
      style={{ backgroundColor: surface.bar, height: DOT_PT, width: DOT_PT }}
    />
  );
}

function EventDot({ source }: { source: GoogleEventSource }) {
  const { background } = useGoogleEventColors(source);
  return <Dot color={background} />;
}

function DayNumber({
  count,
  day,
  isOutside,
  isSelected,
  isToday,
  scale,
}: {
  count: number;
  day: Temporal.PlainDate;
  isOutside: boolean;
  isSelected: boolean;
  isToday: boolean;
  scale: number;
}) {
  return (
    <View
      className={`flex-1 ${isOutside ? "opacity-40" : ""}`}
      style={{ paddingTop: CELL_PADDING_PT }}
    >
      <View
        accessibilityHint={
          isSelected ? "Opens this day" : "Lists what is on this day"
        }
        accessibilityLabel={[
          isToday ? "Today" : null,
          formatLongDay(day),
          count === 0 ? "nothing planned" : plural(count, "item"),
        ]
          .filter(Boolean)
          .join(", ")}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        accessible
        className={`items-center justify-center self-center rounded-full ${isToday ? "bg-primary" : ""}`}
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
 * As a day's list opens, only transforms and opacity change, so the grid
 * follows a finger on the list without a layout.
 */
const WeekRow = memo(function WeekRowInner({
  dayWidth,
  index,
  items,
  lines,
  monthKey,
  open,
  scale,
  selectedKey,
  shrink,
  todayKey,
  weekKey,
}: {
  dayWidth: number;
  index: number;
  items: ItemsByDay;
  /** How many bars a cell has room for. */
  lines: number;
  /** YYYY-MM. */
  monthKey: string;
  /** How far the day's list is open, 0 to 1. */
  open: SharedValue<number>;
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
  // A "+N" goes beside the day's number where there is room, and otherwise
  // takes the last line.
  const isMoreBeside = (dayWidth - DAY_NUMBER_PT * scale) / 2 > MORE_PT * scale;
  const { bars, days } = weekBars(
    week,
    items,
    { all: lines, counted: isMoreBeside ? lines : lines - 1 },
    month
  );
  const barHeight = BAR_PT * scale;
  const underNumber = CELL_PADDING_PT + DAY_NUMBER_PT * scale;
  const lineTop = (line: number) =>
    underNumber + BAR_GAP_PT + line * (barHeight + BAR_GAP_PT);
  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -index * shrink * open.get() }],
  }));
  const barsStyle = useAnimatedStyle(() => ({ opacity: 1 - open.get() }));
  const dotsStyle = useAnimatedStyle(() => ({ opacity: open.get() }));
  return (
    <Animated.View
      // Its background covers the bars of the week it moves up over.
      className="border-border bg-background flex-1 flex-row border-t"
      style={[{ paddingHorizontal: ROW_INSET_PT }, rowStyle]}
    >
      {week.map((day, column) => (
        <DayNumber
          count={days[column]?.count ?? 0}
          day={day}
          isOutside={day.month !== month.month}
          isSelected={day.toString() === selectedKey}
          isToday={day.toString() === todayKey}
          key={day.day}
          scale={scale}
        />
      ))}
      <Animated.View
        // The days say how much is on them: VoiceOver skips the bars.
        accessibilityElementsHidden
        className="absolute top-0 bottom-0"
        pointerEvents="none"
        style={[{ left: ROW_INSET_PT, right: ROW_INSET_PT }, barsStyle]}
      >
        {bars.map(({ bar, column, days: length, key, line, ...ends }) => {
          // A bar that runs on meets its next part.
          const insetLeft = ends.continuesBefore ? 0 : CELL_INSET_PT;
          const insetRight = ends.continuesAfter ? 0 : CELL_INSET_PT;
          const place = {
            ...ends,
            height: barHeight,
            left: column * dayWidth + insetLeft,
            top: lineTop(line),
            width: length * dayWidth - insetLeft - insetRight,
          };
          return "task" in bar.item ? (
            <Bar
              color={taskMarkSwatch(bar.item.task)}
              key={key}
              place={place}
              struck={bar.item.task.status === "done"}
              task
              title={bar.item.task.title}
            />
          ) : (
            <EventBar key={key} place={place} source={bar.item.source} />
          );
        })}
        {days.map(({ more, moreLine }, column) =>
          more > 0 ? (
            <Text
              className={`text-muted-foreground absolute px-1.5 text-[10px] ${isMoreBeside ? "text-right" : ""} ${week[column]?.month === month.month ? "" : "opacity-40"}`}
              key={week[column]?.day}
              maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
              style={{
                left: column * dayWidth,
                lineHeight: BAR_PT,
                top: isMoreBeside
                  ? CELL_PADDING_PT + ((DAY_NUMBER_PT - BAR_PT) / 2) * scale
                  : lineTop(moreLine),
                width: dayWidth,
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
                  color={taskMarkSwatch(dot.item.task)}
                  key={itemKey(dot)}
                  task
                />
              ) : (
                <EventDot key={itemKey(dot)} source={dot.item.source} />
              )
            )}
          </View>
        ))}
      </Animated.View>
    </Animated.View>
  );
});

/** Its props stay the same while the months page, so a month already drawn isn't drawn again. */
const MonthPage = memo(function MonthPageInner({
  monthKey,
  selectedKey,
  ...row
}: Omit<ComponentProps<typeof WeekRow>, "index" | "weekKey">) {
  const month = Temporal.PlainYearMonth.from(monthKey);
  return (
    <>
      {monthGridWeeks(month).map((week, index) => (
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

export function MonthView({
  items,
  onCreate,
  onOpenDay,
  onOpenEvent,
  onOpenTask,
  onOpenWorkout,
  onToggleTask,
  tasks,
  today,
}: {
  items: ItemsByDay;
  onCreate: (day: Temporal.PlainDate) => void;
  onOpenDay: (day: Temporal.PlainDate) => void;
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: Task) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  onToggleTask: (task: Task) => void;
  /** Every task, for those with no day an empty day lists. */
  tasks: Task[] | undefined;
  today: Temporal.PlainDate;
}) {
  const store = useStore();
  const [date, setDate] = useAtom(currentDateAtom);
  const month = date.toPlainYearMonth();
  const { height: paneHeight, width } = usePaneSize();
  const headerHeight = useHeaderHeight();
  // The grid runs under the tab bar, which the bottom inset is as tall as.
  const { bottom: tabBarHeight } = useSafeAreaInsets();
  const scale = useCalendarTextScale();
  const gridHeight = paneHeight - headerHeight - WEEKDAY_ROW_PT;
  const rowHeight = (gridHeight - tabBarHeight) / MONTH_WEEKS;
  const lines = Math.floor(
    (rowHeight - CELL_PADDING_PT - DAY_NUMBER_PT * scale) /
      (BAR_PT * scale + BAR_GAP_PT)
  );
  const smallRowHeight = CELL_PADDING_PT + DAY_NUMBER_PT * scale + DOTS_ROOM_PT;
  const shrink = rowHeight - smallRowHeight;
  const dayWidth = (width - 2 * ROW_INSET_PT) / 7;

  const listsOnOpen = width < WIDE_MONTH_PT;
  const [list, setList] = useState(() => ({ date, isOpen: listsOnOpen }));
  let isOpen = list.isOpen;
  if (!list.date.equals(date)) {
    // The date was set from outside (Today, a picked date): list that day.
    isOpen = listsOnOpen;
    setList({ date, isOpen: listsOnOpen });
  }

  const [savedStrip, setStrip] = useState<MonthStrip>(() => ({
    center: month,
    drawn: [month],
    month,
    origin: month,
  }));
  let strip = savedStrip;
  if (!strip.month.equals(month)) {
    strip = jumpedMonthStrip(strip, month);
    setStrip(strip);
  }
  // One month at a time: all four in one draw held the screen as Month opened,
  // and with `useDeferredValue` React draws all that is waiting in one go.
  // Each waits for the UI thread, which takes longer to put a full month on
  // screen than React takes to draw the next: those waiting landed together.
  useEffect(() => {
    if (withNextMonth(strip) !== strip) {
      const drawNextMonth = () =>
        startTransition(() => setStrip(withNextMonth));
      scheduleOnUI(() => {
        "worklet";
        scheduleOnRN(drawNextMonth);
      });
    }
  }, [strip]);
  const inView = monthsBetween(strip.origin, strip.month);
  // A day's list is hidden until a day is pressed, so when Month opens without
  // one it's drawn right after what shows.
  const hasList = useDeferredValue(true, isOpen) || isOpen;

  /** The slot at the strip's left edge; between slots while it moves. */
  const position = useSharedValue(0);
  /** The slot it rests at, or is sliding to. */
  const rest = useSharedValue(0);
  const dragStart = useSharedValue(0);

  const turnMonth = (months: number) => {
    selectionHaptic();
    // From the store: a second swipe can come before this is drawn again.
    const next = monthDate(
      store.get(currentDateAtom).toPlainYearMonth().add({ months }),
      today
    );
    setDate(next);
    setList((current) => ({ date: next, isOpen: current.isOpen }));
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

  // Shared values: a tapped day is marked and its list starts to open in
  // the frame the finger lifts, while React is still drawing the list.
  const weeks = monthGridWeeks(month);
  const dateKey = date.toString();
  const daysIntoPage = weeks[0]?.[0]?.until(date).days ?? 0;
  const dateWeek = Math.floor(daysIntoPage / 7);
  const dateColumn = daysIntoPage % 7;
  const open = useSharedValue(isOpen ? 1 : 0);
  const chosenColumn = useSharedValue(dateColumn);
  const chosenWeek = useSharedValue(dateWeek);
  const isChosen = useSharedValue(isOpen);
  /** A day was tapped with no list open, and what's drawn is another day's. */
  const isOtherDays = useSharedValue(false);
  useEffect(() => {
    isOtherDays.set(false);
    isChosen.set(isOpen);
    if (isOpen) {
      chosenColumn.set(dateColumn);
      chosenWeek.set(dateWeek);
    }
    open.set(
      withTiming(isOpen ? 1 : 0, { duration: LIST_MS, easing: EASE_OUT })
    );
  }, [
    chosenColumn,
    chosenWeek,
    dateColumn,
    dateWeek,
    isChosen,
    isOpen,
    isOtherDays,
    open,
  ]);

  /** A style passes `open.get()` itself, so it is worked out again as the list moves. */
  const rowHeightAt = (opened: number) => {
    "worklet";
    return rowHeight - shrink * opened;
  };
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
  const pickPressedDay = (week: number, column: number) => {
    const day = weeks[week]?.[column];
    if (!day) {
      return;
    }
    if (isOpen && day.equals(date)) {
      onOpenDay(day);
      return;
    }
    selectionHaptic();
    setDate(day);
    setList({ date: day, isOpen: true });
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
      if (open.get() === 0) {
        isOtherDays.set(
          pressedColumn.get() !== dateColumn || pressedWeek.get() !== dateWeek
        );
      }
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
    opacity: isOtherDays.get() ? 0 : open.get(),
    transform: [{ translateY: MONTH_WEEKS * rowHeightAt(open.get()) }],
  }));

  /** Grows about the picked day, or about its middle for a view chosen in the menu. */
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
  const dayRows = dayItemsInOrder(dateKey, items);
  const planned =
    dayRows.length === 0 ? nextPlannedDays(date, items, NEXT_DAYS) : [];
  const undated =
    dayRows.length === 0 && planned.length === 0
      ? slotTasks(tasks ?? [], today).inbox.slice(0, UNDATED_TASKS)
      : [];
  return (
    // Over the day view, which stays built under it.
    <Animated.View className="bg-background flex-1" exiting={zoomIntoDay}>
      <View
        accessibilityLabel={visibleMonthsTitle(
          month.toPlainDate({ day: 1 }),
          1
        )}
        accessibilityRole="header"
        accessible
        className="border-border flex-row items-center border-t"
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
              {monthStripSlots(strip).map((slot) => {
                const page = strip.origin.add({ months: slot }).toString();
                return (
                  <View
                    accessibilityElementsHidden={slot !== inView}
                    className="absolute top-0 bottom-0"
                    // Always a view of its own: React Native draws none for
                    // the month in view, whose elements aren't hidden, so
                    // each turn took both months' weeks out and put them
                    // back, and an iPad searched them all for keyboard focus.
                    collapsable={false}
                    key={page}
                    style={{
                      left: slot * width,
                      paddingBottom: tabBarHeight,
                      width,
                    }}
                  >
                    <MonthPage
                      dayWidth={dayWidth}
                      items={items}
                      lines={lines}
                      monthKey={page}
                      open={open}
                      scale={scale}
                      selectedKey={slot === inView && isOpen ? dateKey : null}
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
          accessibilityElementsHidden={!isOpen}
          className="border-border bg-background absolute top-0 right-0 left-0 border-t"
          pointerEvents={isOpen ? "auto" : "none"}
          style={[
            { height: gridHeight - MONTH_WEEKS * smallRowHeight },
            listStyle,
          ]}
        >
          {hasList ? (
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
              planned={planned}
              plannedThrough={lastLoadedDay(date)}
              rows={dayRows}
              today={today}
              undated={undated}
            />
          ) : null}
        </Animated.View>
      </View>
    </Animated.View>
  );
}
