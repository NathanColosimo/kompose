import {
  currentDateAtom,
  todayPlainDateAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import { weekOf } from "@kompose/state/temporal-utils";
import { useAtom, useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { useDeferredValue, useMemo, useState } from "react";
import { PixelRatio, View } from "react-native";
import { usePanGesture } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { Temporal } from "temporal-polyfill";
import { EASE_OUT } from "@/lib/easing";
import { selectionHaptic } from "@/lib/haptics";
import { usePaneSize } from "@/lib/layout";
import { cn } from "@/lib/utils";
import type { DayStrip } from "./day-paging";
import { jumpedStrip, releasePage, stripSlots } from "./day-paging";

export const TIME_GUTTER_WIDTH_PT = 56;

export const PAGE_ACTIVATION_PT = 12;
export const PAGE_VERTICAL_TOLERANCE_PT = 10;

export const LANDED_PT = 4;

/** No bounce: a page that overshot would show the edge of a page not drawn. */
export const SETTLE_SPRING = {
  dampingRatio: 1,
  duration: 300,
  overshootClamping: true,
};

/**
 * For a turn with no speed to carry. The spring from rest moves 3% of a
 * page in its first frame, so the page seemed to wait before it went.
 */
const TURN_TIMING = { duration: 300, easing: EASE_OUT };

interface StripDay {
  date: Temporal.PlainDate;
  inView: boolean;
  /** YYYY-MM-DD. */
  key: string;
  slot: number;
}

export function useDayPager({
  drawn,
  enabled,
  keptDay,
  maxDays,
  week,
}: {
  /** The pages drawn: the one in view and those around it, only the one in view, or none. */
  drawn: "around" | "page" | "none";
  enabled: boolean;
  /** A day (YYYY-MM-DD) that stays drawn however far the strip is paged. */
  keptDay?: string;
  /** The most days shown, of the shared preference (`dayCounts`). */
  maxDays: number;
  week: boolean;
}) {
  const [pickedDate, setDate] = useAtom(currentDateAtom);
  const pickedCount = Math.min(
    maxDays,
    Math.max(1, useAtomValue(visibleDaysCountAtom))
  );
  const count = week ? 7 : pickedCount;
  // Memoized by hand here and below: the compiler leaves values made between
  // hook calls unmemoized, and a new date or day list each render drew every
  // strip row's days again.
  const date = useMemo(
    () => (week ? weekOf(pickedDate) : pickedDate),
    [pickedDate, week]
  );
  const { width } = usePaneSize();
  // Whole pixels, so a column far along the strip still lands on one.
  const dayWidth =
    Math.floor(((width - TIME_GUTTER_WIDTH_PT) / count) * PixelRatio.get()) /
    PixelRatio.get();

  const [savedStrip, setStrip] = useState<DayStrip>(() => ({
    center: date,
    count,
    date,
    origin: date,
  }));
  let strip = savedStrip;
  if (!strip.date.equals(date) || strip.count !== count) {
    strip = jumpedStrip(strip, date, count);
    setStrip(strip);
  }
  // A strip that comes back on screen draws its page in view first, as a
  // first draw does: its neighbours are no longer there to be kept.
  const settled = useDeferredValue<DayStrip | null>(
    drawn === "around" ? strip : null,
    null
  );
  const today = useAtomValue(todayPlainDateAtom);
  const todayPage = useMemo(
    () => (week ? weekOf(today) : today),
    [today, week]
  );
  const days = useMemo((): StripDay[] => {
    if (drawn === "none") {
      return [];
    }
    const firstInView = strip.origin.until(strip.date).days;
    const slots = stripSlots(
      strip,
      settled,
      todayPage,
      keptDay ? Temporal.PlainDate.from(keptDay) : undefined
    );
    return slots.map((slot) => {
      const day = strip.origin.add({ days: slot });
      return {
        date: day,
        inView: slot >= firstInView && slot < firstInView + count,
        key: day.toString(),
        slot,
      };
    });
  }, [count, drawn, keptDay, settled, strip, todayPage]);

  const position = useSharedValue(0);
  const rest = useSharedValue(0);
  const dragStart = useSharedValue(0);

  const turnPage = (turnedDays: number) => {
    selectionHaptic();
    setDate((current) => current.add({ days: turnedDays }));
    // The page being left stays drawn with its neighbours until the strip
    // comes to rest on the new one.
    setStrip((current) => ({
      ...current,
      center: current.date,
      date: current.date.add({ days: turnedDays }),
    }));
  };
  const comeToRest = () =>
    setStrip((current) =>
      current.center.equals(current.date)
        ? current
        : { ...current, center: current.date }
    );

  const slide = (pages: number, daysPerSecond: number) => {
    "worklet";
    const next = rest.get() + pages * count;
    rest.set(next);
    position.set(
      daysPerSecond === 0
        ? withTiming(next, TURN_TIMING)
        : withSpring(next, { ...SETTLE_SPRING, velocity: daysPerSecond })
    );
    if (pages !== 0) {
      scheduleOnRN(turnPage, pages * count);
    }
  };

  // The spring takes another 300 ms to finish its last point of travel,
  // long after the page looks still, so the strip counts as landed sooner.
  useAnimatedReaction(
    () => Math.abs(position.get() - rest.get()) * dayWidth < LANDED_PT,
    (landed, wasLanded) => {
      if (landed && !wasLanded) {
        scheduleOnRN(comeToRest);
      }
    }
  );

  const gesture = usePanGesture({
    activeOffsetX: [-PAGE_ACTIVATION_PT, PAGE_ACTIVATION_PT],
    enabled,
    failOffsetY: [-PAGE_VERTICAL_TOLERANCE_PT, PAGE_VERTICAL_TOLERANCE_PT],
    // Two fingers are a pinch, which zooms the grid.
    maxPointers: 1,
    onActivate: () => {
      "worklet";
      cancelAnimation(position);
      dragStart.set(position.get());
    },
    onDeactivate: (event) => {
      "worklet";
      slide(
        releasePage((position.get() - rest.get()) / count, -event.velocityX),
        -event.velocityX / dayWidth
      );
    },
    onUpdate: (event) => {
      "worklet";
      // One page each way is as far as a single drag goes.
      const dragged = dragStart.get() - event.translationX / dayWidth;
      position.set(
        Math.min(Math.max(dragged, rest.get() - count), rest.get() + count)
      );
    },
  });

  // A percentage is of the strip's own width, one day, so the strip stays
  // on its slot when the day count changes that width.
  const stripStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: `${-position.get() * 100}%` }],
  }));

  return {
    count,
    date,
    days,
    dayWidth,
    gesture,
    page: (pages: 1 | -1) => scheduleOnUI(slide, pages, 0),
    /** The slot at the strip's left edge; between slots while it moves. */
    position,
    /** The slot the strip rests at, or is sliding to. */
    rest,
    todayPage,
    /** `page`, for a worklet. */
    slide,
    /** The slot of the first day in view, or being slid to. */
    slot: strip.origin.until(strip.date).days,
    stripStyle,
  };
}

export type DayPager = ReturnType<typeof useDayPager>;

interface StripRowHeights {
  /** Of a day not in `heights`. */
  empty: number;
  /** For each drawn day, by slot. */
  heights: Record<number, number>;
}

/**
 * A row's height with the strip at `at`. Between two slots, the row is
 * between the heights of the days in view from each.
 */
export function stripRowHeight(
  at: number,
  count: number,
  { empty, heights }: StripRowHeights
): number {
  "worklet";
  const heightFrom = (slot: number) => {
    let tallest = empty;
    for (let day = slot; day < slot + count; day += 1) {
      tallest = Math.max(tallest, heights[day] ?? 0);
    }
    return tallest;
  };
  const from = heightFrom(Math.floor(at));
  const to = heightFrom(Math.floor(at) + 1);
  return from + (to - from) * (at - Math.floor(at));
}

/** A row over the hours, as tall as the days in view need. */
export function StripRow({
  borders,
  children,
  className,
  heights,
  pager: { count, position, slot },
}: {
  /** Part of the row's height, as `heights` counts them. */
  borders: string;
  children: ReactNode;
  className?: string;
  heights: StripRowHeights;
  pager: Pick<DayPager, "count" | "position" | "slot">;
}) {
  const height = stripRowHeight(slot, count, heights);
  // A page's own change of height, as with its first tasks, is in `base`:
  // React draws it at once, with the hours under it. An animated style comes
  // some frames after a drawing, so only the turns between pages are in one.
  // A jump back from a taller page can take `base` below zero, as a margin
  // may be and a height not.
  const [drawn, setDrawn] = useState({ base: height, height, slot });
  if (drawn.height !== height || drawn.slot !== slot) {
    const grown = drawn.slot === slot ? height - drawn.height : 0;
    setDrawn({ base: drawn.base + grown, height, slot });
  }
  const { base } = drawn;
  const turn = useAnimatedStyle(() => ({
    marginBottom: stripRowHeight(position.get(), count, heights) - base,
  }));
  return (
    <View className={className}>
      <Animated.View style={[{ marginTop: base }, turn]} />
      <View className={cn("border-border absolute inset-0 flex-row", borders)}>
        {children}
      </View>
    </View>
  );
}

export function DayStripRow({
  children,
  over,
  pager,
  raisedDay,
}: {
  children: (day: StripDay) => ReactNode;
  /** Drawn over the days. It places itself: a slot's day is `slot * dayWidth` from the left. */
  over?: ReactNode;
  pager: Pick<DayPager, "count" | "days" | "dayWidth" | "stripStyle">;
  /** A day drawn over its neighbours, while a task is dragged out of it. */
  raisedDay?: string;
}) {
  const { count, days, dayWidth, stripStyle } = pager;
  const first = days[0]?.slot ?? 0;
  const last = days.at(-1)?.slot ?? 0;
  return (
    // As wide as the days in view: days are whole pixels, so up to a pixel a
    // day is left over, where the next page showed.
    <View
      className="flex-1 overflow-hidden"
      style={{ maxWidth: count * dayWidth }}
    >
      <Animated.View
        className="h-full"
        style={[{ width: dayWidth }, stripStyle]}
      >
        <View
          className="h-full flex-row"
          style={{
            left: first * dayWidth,
            width: (last - first + 1) * dayWidth,
          }}
        >
          {days.map((day, index) => (
            <View
              accessibilityElementsHidden={!day.inView}
              key={day.key}
              style={{
                // Slots between drawn days stay empty after a jump.
                marginLeft:
                  (day.slot - (days[index - 1]?.slot ?? day.slot - 1) - 1) *
                  dayWidth,
                width: dayWidth,
                zIndex: day.key === raisedDay ? 1 : 0,
              }}
            >
              {children(day)}
            </View>
          ))}
        </View>
        {over}
      </Animated.View>
    </View>
  );
}
