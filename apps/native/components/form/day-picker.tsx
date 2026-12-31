import { MONTH_WEEKS, monthGridWeeks } from "@kompose/state/month-grid";
import { formatLongDay } from "@kompose/state/temporal-utils";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import React from "react";
import type { ScrollViewInstance } from "react-native";
import { Platform, Pressable, ScrollView, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  useReducedMotion,
} from "react-native-reanimated";
import { Temporal } from "temporal-polyfill";
import { monthsBetween } from "@/components/calendar/month-grid";
import { visibleMonthsTitle } from "@/components/calendar/visible-months";
import { VALUE_FILL } from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { selectionHaptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

const CELL_PT = 44;
const DAY_PT = 38;
const HEADING_PT = 44;
const WEEKDAY_ROW_PT = 24;
const GRID_PT = MONTH_WEEKS * CELL_PT;
/** A hundred years: further than anyone pages. */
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
      {monthGridWeeks(month).map((week) => (
        <View className="flex-row" key={week[0].toString()}>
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
                  day.year === thisYear
                    ? formatLongDay(day)
                    : day.toLocaleString(undefined, {
                        day: "numeric",
                        month: "long",
                        weekday: "long",
                        year: "numeric",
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
                    // Android squares a fill that comes after the view is built.
                    key={
                      Platform.OS === "android" && isChosen ? "chosen" : "day"
                    }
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

function MonthChoices({
  minimum,
  onPick,
  shown,
  today,
  year,
}: {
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

export function DayPicker({
  minimum,
  onChange,
  today,
  value,
}: {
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
  /** Keep the same starting offset until the width changes. A new offset would scroll the picker. */
  const [frame, setFrame] = React.useState<{
    start: { x: number; y: number };
    width: number;
  } | null>(null);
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

  // The value was set from outside the grid: the grid goes to its month.
  const valueKey = value?.toString() ?? null;
  const showValueMonth = React.useEffectEvent((key: string | null) => {
    const next = key ? Temporal.PlainYearMonth.from(key) : null;
    if (next && !next.equals(month)) {
      showMonth(next, false);
    }
  });
  // oxlint-disable-next-line react/set-state-in-effect -- It also scrolls the grid
  React.useEffect(() => showValueMonth(valueKey), [valueKey]);

  function pickDay(day: Temporal.PlainDate) {
    selectionHaptic();
    const dayMonth = day.toPlainYearMonth();
    if (!dayMonth.equals(month)) {
      showMonth(dayMonth, !reducedMotion);
    }
    onChange(day);
  }
  // The pages keep the first `onPick` they were given, so it reads what a
  // tap does when the tap comes.
  const latestPickDay = React.useRef(pickDay);
  React.useLayoutEffect(() => {
    latestPickDay.current = pickDay;
  });
  const onPick = React.useCallback(
    (day: Temporal.PlainDate) => latestPickDay.current(day),
    []
  );

  const isChoosingMonth = yearShown !== null;
  const weekdays = monthGridWeeks(month)[0];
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
          // Kept as a view: a form sheet gives a scroll view that is a
          // direct native child of its content the whole sheet's frame.
          collapsable={false}
          pointerEvents={isChoosingMonth ? "none" : "auto"}
          style={{ opacity: isChoosingMonth ? 0 : 1 }}
        >
          <View
            accessibilityElementsHidden
            className="flex-row items-center"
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
            // Android takes an offset only as the view is built, so it is
            // built again once the pages have their width.
            key={Platform.OS === "android" && frame ? "months" : "month"}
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
                if (!frame && offset !== 0) {
                  return null;
                }
                return (
                  <View
                    // The months either side are off screen: VoiceOver skips them.
                    accessibilityElementsHidden={offset !== 0}
                    className="absolute top-0"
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
                      valueKey={valueKey}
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
              selectionHaptic();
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
