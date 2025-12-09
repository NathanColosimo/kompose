import * as Haptics from "expo-haptics";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react-native";
import React from "react";
import type { ScrollViewInstance } from "react-native";
import { Pressable, ScrollView, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  useReducedMotion,
} from "react-native-reanimated";
import { Temporal } from "temporal-polyfill";
import {
  MONTH_WEEKS,
  monthGridWeeks,
  monthsBetween,
  WEEK_START,
} from "@/components/calendar/month-grid";
import { visibleMonthsTitle } from "@/components/calendar/visible-months";
import { VALUE_FILL } from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

/** A day's cell is this tall and a seventh of the grid wide; its circle is smaller. */
const CELL_PT = 44;
const DAY_PT = 38;
const HEADING_PT = 44;
const WEEKDAY_ROW_PT = 24;
const GRID_PT = MONTH_WEEKS * CELL_PT;
/**
 * How many months the grid pages back from the one it opened on, and on
 * from it: a hundred years, further than anyone pages.
 */
const MONTHS_EACH_WAY = 1200;
/** A touch that becomes a swipe doesn't light the day it started on. */
const PRESS_DELAY_MS = 100;
/** The grid's numbers stop growing with the system text size here: a cell is a fixed size. */
const MAX_TEXT_SCALE = 1.3;
const MONTHS_OF_YEAR = Array.from({ length: 12 }, (_, index) => index + 1);

function monthIsBefore(
  month: Temporal.PlainYearMonth,
  other: Temporal.PlainYearMonth
) {
  return Temporal.PlainYearMonth.compare(month, other) < 0;
}

/** A chevron over one column of the grid, so it lines up with the days under it. */
function StepButton({
  accessibilityLabel,
  disabled = false,
  icon,
  onPress,
}: {
  accessibilityLabel: string;
  disabled?: boolean;
  icon: typeof ChevronLeft;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      className="w-[14.28%] items-center justify-center self-stretch active:opacity-50"
      disabled={disabled}
      onPress={onPress}
    >
      <Icon
        as={icon}
        className={disabled ? "text-muted-foreground/40" : undefined}
        size={22}
      />
    </Pressable>
  );
}

/**
 * One month of days: six weeks, so every month is the same height. The days
 * of the months before and after are drawn quieter and can be picked too.
 * Its props are text so that it is drawn again only when what it shows
 * changes: a form draws its closed pickers again with every letter typed.
 */
const MonthPage = React.memo(function MonthPageInner({
  minimumKey,
  monthKey,
  onPick,
  todayKey,
  valueKey,
}: {
  /** The first day that can be picked (YYYY-MM-DD), if there is one. */
  minimumKey: string | null;
  /** YYYY-MM. */
  monthKey: string;
  onPick: (day: Temporal.PlainDate) => void;
  todayKey: string;
  valueKey: string | null;
}) {
  const month = Temporal.PlainYearMonth.from(monthKey);
  const thisYear = Temporal.PlainDate.from(todayKey).year;
  return (
    <View>
      {monthGridWeeks(month, WEEK_START).map((week) => (
        <View className="flex-row" key={week[0]?.toString()}>
          {week.map((day) => {
            const key = day.toString();
            const isChosen = key === valueKey;
            const isToday = key === todayKey;
            const isOutside = day.month !== month.month;
            const disabled = minimumKey !== null && key < minimumKey;
            return (
              <Pressable
                accessibilityLabel={[
                  isToday ? "Today" : null,
                  day.toLocaleString(undefined, {
                    day: "numeric",
                    month: "long",
                    weekday: "long",
                    year: day.year === thisYear ? undefined : "numeric",
                  }),
                ]
                  .filter(Boolean)
                  .join(", ")}
                accessibilityRole="button"
                accessibilityState={{ disabled, selected: isChosen }}
                className="flex-1 items-center justify-center"
                disabled={disabled}
                key={key}
                onPress={() => onPick(day)}
                style={{ height: CELL_PT }}
                unstable_pressDelay={PRESS_DELAY_MS}
              >
                {({ pressed }) => (
                  <View
                    className={cn(
                      "items-center justify-center rounded-full",
                      isChosen && "bg-foreground",
                      isToday &&
                        !isChosen &&
                        "border-foreground border-[1.5px]",
                      pressed && !isChosen && VALUE_FILL,
                      disabled && "opacity-30"
                    )}
                    style={{ height: DAY_PT, width: DAY_PT }}
                  >
                    <Text
                      className={cn(
                        "text-[17px]",
                        isChosen && "font-sans-medium text-background",
                        isOutside && !isChosen && "text-muted-foreground/70"
                      )}
                      maxFontSizeMultiplier={MAX_TEXT_SCALE}
                    >
                      {day.day}
                    </Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
});

/**
 * The months of a year to go to, over the days: the way to a month that is
 * far off. The month the days are on is filled, and this month is ringed.
 */
function MonthChoices({
  minimum,
  onPick,
  shown,
  today,
  year,
}: {
  /** The first month that can be gone to, if there is one. */
  minimum: Temporal.PlainYearMonth | undefined;
  onPick: (month: Temporal.PlainYearMonth) => void;
  shown: Temporal.PlainYearMonth;
  today: Temporal.PlainDate;
  year: number;
}) {
  return (
    <Animated.View
      className="absolute inset-0 flex-row flex-wrap content-around"
      entering={FadeIn.duration(150)}
      exiting={FadeOut.duration(100)}
    >
      {MONTHS_OF_YEAR.map((number) => {
        const month = Temporal.PlainYearMonth.from({ month: number, year });
        const firstDay = month.toPlainDate({ day: 1 });
        const isShown = month.equals(shown);
        const isThisMonth = month.equals(today.toPlainYearMonth());
        const disabled = minimum !== undefined && monthIsBefore(month, minimum);
        return (
          <Pressable
            accessibilityLabel={visibleMonthsTitle(firstDay, 1)}
            accessibilityRole="button"
            accessibilityState={{ disabled, selected: isShown }}
            className="w-1/3 items-center justify-center"
            disabled={disabled}
            key={number}
            onPress={() => onPick(month)}
            style={{ height: CELL_PT }}
          >
            {({ pressed }) => (
              <View
                className={cn(
                  "h-10 w-[104px] items-center justify-center rounded-full",
                  isShown && "bg-foreground",
                  isThisMonth && !isShown && "border-foreground border-[1.5px]",
                  pressed && !isShown && VALUE_FILL,
                  disabled && "opacity-30"
                )}
              >
                <Text
                  className={cn(
                    "text-[17px]",
                    isShown && "font-sans-medium text-background"
                  )}
                  maxFontSizeMultiplier={MAX_TEXT_SCALE}
                >
                  {firstDay.toLocaleString(undefined, { month: "short" })}
                </Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </Animated.View>
  );
}

/**
 * A month of days to pick one from, in the app's own type: the calendar of
 * every form row and sheet that asks for a day. With no `value` no day is
 * filled, and nothing changes until one is tapped. Today is ringed.
 *
 * The months are pages of a native paging scroll view, so a swipe between
 * them has the system's own feel, and on a pushed page the system decides
 * between it and the swipe back as it does for any sideways scroller. Only
 * the month in view and the one on each side are drawn. The heading opens
 * the months of a year, for a month that is far off.
 */
export function DayPicker({
  minimum,
  onChange,
  today,
  value,
}: {
  /** The first day that can be picked. Earlier months can't be paged to. */
  minimum?: Temporal.PlainDate;
  onChange: (day: Temporal.PlainDate) => void;
  today: Temporal.PlainDate;
  value: Temporal.PlainDate | null;
}) {
  const reducedMotion = useReducedMotion();
  const scroll = React.useRef<ScrollViewInstance>(null);
  const [month, setMonth] = React.useState(() =>
    (value ?? today).toPlainYearMonth()
  );
  /** The month of the first page; the pages never move. */
  const [origin] = React.useState(() =>
    month.subtract({ months: MONTHS_EACH_WAY })
  );
  /** A page's width, and where the scroll view started: given once, as a new offset would scroll it. */
  const [frame, setFrame] = React.useState<{
    start: { x: number; y: number };
    width: number;
  } | null>(null);
  /** The year whose months are shown over the days, while they are. */
  const [yearShown, setYearShown] = React.useState<number | null>(null);
  /** A chevron's slide is under way: the month is already the one it ends on. */
  const isSliding = React.useRef(false);

  const minimumMonth = minimum?.toPlainYearMonth();
  const pageOf = (shown: Temporal.PlainYearMonth) =>
    monthsBetween(origin, shown);

  function showMonth(next: Temporal.PlainYearMonth, animated: boolean) {
    setMonth(next);
    if (!frame) {
      return;
    }
    // From the month's own page: a tap that comes while the last slide is
    // still going ends that slide, so the page slid from is one that is drawn.
    scroll.current?.scrollTo({
      animated: false,
      x: pageOf(month) * frame.width,
    });
    isSliding.current = animated;
    scroll.current?.scrollTo({ animated, x: pageOf(next) * frame.width });
  }

  // The value was set from outside the grid (typed in a title, moved with
  // another date): the grid goes to its month.
  const valueMonthKey = value?.toPlainYearMonth().toString() ?? null;
  const showValueMonth = React.useEffectEvent((key: string | null) => {
    if (key && key !== month.toString()) {
      showMonth(Temporal.PlainYearMonth.from(key), false);
    }
  });
  React.useEffect(() => showValueMonth(valueMonthKey), [valueMonthKey]);

  function pickDay(day: Temporal.PlainDate) {
    Haptics.selectionAsync().catch(() => undefined);
    const dayMonth = day.toPlainYearMonth();
    if (!dayMonth.equals(month)) {
      showMonth(dayMonth, !reducedMotion);
    }
    onChange(day);
  }
  // The pages keep the first `onPick` they were given, so it reads what a
  // tap does when the tap comes.
  const latestPickDay = React.useRef(pickDay);
  latestPickDay.current = pickDay;
  const onPick = React.useCallback(
    (day: Temporal.PlainDate) => latestPickDay.current(day),
    []
  );

  const isChoosingMonth = yearShown !== null;
  const weekdays = monthGridWeeks(month, WEEK_START)[0] ?? [];
  const todayKey = today.toString();
  const heading = isChoosingMonth
    ? String(yearShown)
    : visibleMonthsTitle(month.toPlainDate({ day: 1 }), 1);

  return (
    // The heading starts level with a form row's label, 16pt into its card.
    <View className="px-2 pb-2">
      <View className="flex-row items-center" style={{ height: HEADING_PT }}>
        <Pressable
          accessibilityHint={
            isChoosingMonth ? "Shows the days" : "Shows the months of the year"
          }
          accessibilityLabel={heading}
          accessibilityRole="button"
          accessibilityState={{ expanded: isChoosingMonth }}
          className="flex-1 flex-row items-center gap-1 self-stretch pl-2 active:opacity-60"
          onPress={() => setYearShown(isChoosingMonth ? null : month.year)}
        >
          <Text
            className="font-sans-medium text-[17px]"
            maxFontSizeMultiplier={MAX_TEXT_SCALE}
          >
            {heading}
          </Text>
          <Icon
            as={ChevronDown}
            className="text-muted-foreground"
            size={16}
            style={{
              transform: [{ rotate: isChoosingMonth ? "180deg" : "0deg" }],
            }}
          />
        </Pressable>
        {isChoosingMonth ? (
          <>
            <StepButton
              accessibilityLabel="Previous year"
              disabled={
                minimumMonth !== undefined && yearShown <= minimumMonth.year
              }
              icon={ChevronLeft}
              onPress={() => setYearShown(yearShown - 1)}
            />
            <StepButton
              accessibilityLabel="Next year"
              icon={ChevronRight}
              onPress={() => setYearShown(yearShown + 1)}
            />
          </>
        ) : (
          <>
            <StepButton
              accessibilityLabel="Previous month"
              disabled={
                minimumMonth !== undefined &&
                !monthIsBefore(minimumMonth, month)
              }
              icon={ChevronLeft}
              onPress={() =>
                showMonth(month.subtract({ months: 1 }), !reducedMotion)
              }
            />
            <StepButton
              accessibilityLabel="Next month"
              icon={ChevronRight}
              onPress={() =>
                showMonth(month.add({ months: 1 }), !reducedMotion)
              }
            />
          </>
        )}
      </View>
      <View>
        <View
          accessibilityElementsHidden={isChoosingMonth}
          // Kept as a view of its own. A form sheet takes a scroll view
          // that is a direct child of its content for the sheet's own and
          // gives it the whole sheet's frame; left to React Native this
          // view is folded away, and in "Go to date" the months were drawn
          // over the heading.
          collapsable={false}
          importantForAccessibility={
            isChoosingMonth ? "no-hide-descendants" : "auto"
          }
          pointerEvents={isChoosingMonth ? "none" : "auto"}
          style={{ opacity: isChoosingMonth ? 0 : 1 }}
        >
          <View
            accessibilityElementsHidden
            className="flex-row items-center"
            importantForAccessibility="no-hide-descendants"
            style={{ height: WEEKDAY_ROW_PT }}
          >
            {weekdays.map((day) => (
              <Text
                className="text-muted-foreground flex-1 text-center text-[12px]"
                key={day.dayOfWeek}
                maxFontSizeMultiplier={MAX_TEXT_SCALE}
              >
                {day.toLocaleString(undefined, { weekday: "short" })}
              </Text>
            ))}
          </View>
          <ScrollView
            // A negative inset is where the scroll view stops: the first
            // month that can be picked from.
            contentInset={
              frame && minimumMonth
                ? { left: -pageOf(minimumMonth) * frame.width }
                : undefined
            }
            contentOffset={frame?.start}
            horizontal
            onLayout={({ nativeEvent: { layout } }) => {
              if (layout.width !== frame?.width) {
                setFrame({
                  start: { x: pageOf(month) * layout.width, y: 0 },
                  width: layout.width,
                });
              }
            }}
            onMomentumScrollEnd={() => {
              isSliding.current = false;
            }}
            onScroll={({ nativeEvent: { contentOffset } }) => {
              if (isSliding.current || !frame) {
                return;
              }
              const inView = origin.add({
                months: Math.round(contentOffset.x / frame.width),
              });
              if (!inView.equals(month)) {
                setMonth(inView);
              }
            }}
            onScrollBeginDrag={() => {
              isSliding.current = false;
            }}
            pagingEnabled
            ref={scroll}
            scrollEventThrottle={16}
            scrollsToTop={false}
            showsHorizontalScrollIndicator={false}
            // A sideways scroller draws no vertical bar, but iOS reads one
            // out to VoiceOver ("Vertical scroll bar, 2,401 pages").
            showsVerticalScrollIndicator={false}
          >
            <View
              style={{
                height: GRID_PT,
                width: frame ? (2 * MONTHS_EACH_WAY + 1) * frame.width : "100%",
              }}
            >
              {[-1, 0, 1].map((offset) => {
                const page = month.add({ months: offset });
                if (minimumMonth && monthIsBefore(page, minimumMonth)) {
                  return null;
                }
                // Before the width is known the month in view is the only
                // page, and fills the grid.
                if (!frame && offset !== 0) {
                  return null;
                }
                return (
                  <View
                    // The months either side are off screen: VoiceOver skips them.
                    accessibilityElementsHidden={offset !== 0}
                    className="absolute top-0"
                    importantForAccessibility={
                      offset === 0 ? "auto" : "no-hide-descendants"
                    }
                    key={page.toString()}
                    style={
                      frame
                        ? {
                            left: pageOf(page) * frame.width,
                            width: frame.width,
                          }
                        : { left: 0, width: "100%" }
                    }
                  >
                    <MonthPage
                      minimumKey={minimum?.toString() ?? null}
                      monthKey={page.toString()}
                      onPick={onPick}
                      todayKey={todayKey}
                      valueKey={value?.toString() ?? null}
                    />
                  </View>
                );
              })}
            </View>
          </ScrollView>
        </View>
        {isChoosingMonth ? (
          <MonthChoices
            minimum={minimumMonth}
            onPick={(picked) => {
              Haptics.selectionAsync().catch(() => undefined);
              showMonth(picked, false);
              setYearShown(null);
            }}
            shown={month}
            today={today}
            year={yearShown}
          />
        ) : null}
      </View>
    </View>
  );
}
