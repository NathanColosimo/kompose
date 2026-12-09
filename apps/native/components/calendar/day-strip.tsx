import {
  currentDateAtom,
  todayPlainDateAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import * as Haptics from "expo-haptics";
import { useAtom, useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { useDeferredValue, useEffect, useState } from "react";
import { PixelRatio, View } from "react-native";
import { usePanGesture } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { Temporal } from "temporal-polyfill";
import { useIsWorkspace, usePaneSize } from "@/lib/layout";
import type { DayStrip } from "./day-paging";
import { jumpedStrip, releasePage, stripSlots } from "./day-paging";

/** The hour labels' column, left of the days. */
export const TIME_GUTTER_WIDTH_PT = 56;

/** The most days a phone's calendar shows. */
const PHONE_MAX_DAYS = 3;
/**
 * The narrowest day the sidebar's list gives up width for, and the
 * workspace's choices of where to draw the sidebar and the inspector
 * reckon with.
 */
const MIN_DAY_WIDTH_PT = 96;
/**
 * The narrowest day the calendar draws in the workspace (the web's least
 * is 138 px). At 96 to 103 pt, two blocks at once broke titles into
 * fragments ("Refa… / cale… / grid", "1:1 / with…"): an upright iPad mini
 * shows five days, an upright 11-inch iPad six, and an upright 13-inch
 * iPad five beside the sidebar or the inspector and the week without.
 */
export const MIN_DAY_SHOWN_PT = 120;

/** The least width a workspace pane showing `days` days takes. */
export function dayStripWidth(days: number) {
  return TIME_GUTTER_WIDTH_PT + days * MIN_DAY_WIDTH_PT;
}

/**
 * How many days fit side by side in a workspace pane `width` wide, at
 * least `minDay` points each.
 */
export function dayCapacity(width: number, minDay = MIN_DAY_WIDTH_PT) {
  return Math.max(
    1,
    Math.min(7, Math.floor((width - TIME_GUTTER_WIDTH_PT) / minDay))
  );
}

/** How many days fit side by side: three on a phone, up to a week wider. */
export function useDayCapacity() {
  const isWorkspace = useIsWorkspace();
  const { width } = usePaneSize();
  if (!isWorkspace) {
    return PHONE_MAX_DAYS;
  }
  return dayCapacity(width, MIN_DAY_SHOWN_PT);
}

/** The days the calendar shows: the chosen count, as many as fit. */
function useVisibleDayCount() {
  return Math.min(useAtomValue(visibleDaysCountAtom), useDayCapacity());
}

/**
 * How long after its days change width the pages around the one in view
 * are drawn. A width change (an inspector opening or closing, the sidebar
 * shown or hidden) slides for 280 ms. Drawing four more pages of days
 * during it held the slide's frames, where only the page in view need be
 * redrawn at once.
 */
const NEIGHBOURS_WAIT_MS = 500;

/**
 * `value`, once it has held for `NEIGHBOURS_WAIT_MS`. A workspace drawn
 * afresh (the window widened from a phone's width) waits too, so its first
 * drawing with blocks is only the page in view.
 */
function useAfterWait(value: number) {
  const isWorkspace = useIsWorkspace();
  const [waited, setWaited] = useState(isWorkspace ? 0 : value);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(value), NEIGHBOURS_WAIT_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return waited;
}

/** A swipe starts paging after this much sideways travel. */
export const PAGE_ACTIVATION_PT = 12;
/** A touch that first travels this far up or down scrolls the grid instead. */
export const PAGE_VERTICAL_TOLERANCE_PT = 10;

/** A sliding strip has landed once it is this close to its resting place. */
export const LANDED_PT = 4;

/**
 * How the strip settles, carrying the finger's speed after a drag. No
 * bounce: a page that overshot would show the edge of a page not drawn.
 */
export const SETTLE_SPRING = {
  dampingRatio: 1,
  duration: 300,
  overshootClamping: true,
};

interface StripDay {
  date: Temporal.PlainDate;
  /** Whether it is on the page in view, not drawn ahead beside it. */
  inView: boolean;
  /** YYYY-MM-DD. */
  key: string;
  slot: number;
}

/**
 * Pages the calendar through its days. The days in view and two pages each
 * side are drawn in one strip, which follows the finger on the UI thread;
 * turning a page moves the strip and draws nothing new until it comes to
 * rest. Setting `currentDateAtom` or the day count anywhere else is a jump:
 * the strip stays put and shows the new days in place.
 */
export function useDayPager({
  drawn,
  enabled,
  keptDay,
}: {
  /** Whether the strip is on screen, not another view in its place. */
  drawn: boolean;
  enabled: boolean;
  /** A day (YYYY-MM-DD) that stays drawn however far the strip is paged. */
  keptDay?: string;
}) {
  const [date, setDate] = useAtom(currentDateAtom);
  const count = useVisibleDayCount();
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
  // first draw does: its neighbours are no longer there to be kept. So does
  // one whose days changed width, and its neighbours wait until the change
  // has played out (`NEIGHBOURS_WAIT_MS`).
  const neighboursDayWidth = useAfterWait(dayWidth);
  const settled = useDeferredValue<DayStrip | null>(
    drawn && neighboursDayWidth === dayWidth ? strip : null,
    null
  );
  const firstInView = strip.origin.until(strip.date).days;
  const today = useAtomValue(todayPlainDateAtom);
  // A strip kept built under another view draws no days until it shows.
  const slots = drawn
    ? stripSlots(
        strip,
        settled,
        today,
        keptDay ? Temporal.PlainDate.from(keptDay) : undefined
      )
    : [];
  const days: StripDay[] = slots.map((slot) => {
    const day = strip.origin.add({ days: slot });
    return {
      date: day,
      inView: slot >= firstInView && slot < firstInView + count,
      key: day.toString(),
      slot,
    };
  });

  /** The slot at the strip's left edge; between slots while it moves. */
  const position = useSharedValue(0);
  /** The slot it rests at, or is sliding to. */
  const rest = useSharedValue(0);
  const dragStart = useSharedValue(0);

  const turnPage = (turnedDays: number) => {
    Haptics.selectionAsync().catch(() => undefined);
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

  /**
   * Slides `pages` pages on from where the strip rests, starting at
   * `daysPerSecond` (a drag's speed at release).
   */
  const slide = (pages: number, daysPerSecond: number) => {
    "worklet";
    const next = rest.get() + pages * count;
    rest.set(next);
    position.set(
      withSpring(next, { ...SETTLE_SPRING, velocity: daysPerSecond })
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
    /** Slides one page forward (1) or back (-1). */
    page: (pages: 1 | -1) => scheduleOnUI(slide, pages, 0),
    /**
     * The slot at the strip's left edge, between slots while it moves:
     * for what follows a swipe on the UI thread.
     */
    position,
    /** The slot the strip rests at, or is sliding to. */
    rest,
    /** `page`, for a worklet. */
    slide,
    stripStyle,
  };
}

export type DayPager = ReturnType<typeof useDayPager>;

/**
 * The height of a row above the grid that is as tall as the days in view
 * need: `heights` is the row's height for each drawn day, by slot, and
 * `emptyHeight` its height for a day with nothing. It follows a swipe on
 * the UI thread: with the strip between two slots, the row is between the
 * heights of the days in view from each. So what is under the row glides
 * to its place while the page turns, and nothing moves after the page has
 * landed. A change the strip doesn't move for (Today, a picked date, data
 * arriving) sets the height at once.
 */
export function useStripRowHeight(
  { count, position }: Pick<DayPager, "count" | "position">,
  heights: Record<number, number>,
  emptyHeight: number
) {
  return useAnimatedStyle(() => {
    const heightFrom = (slot: number) => {
      let tallest = emptyHeight;
      for (let day = slot; day < slot + count; day += 1) {
        tallest = Math.max(tallest, heights[day] ?? 0);
      }
      return tallest;
    };
    const at = position.get();
    const from = heightFrom(Math.floor(at));
    const to = heightFrom(Math.floor(at) + 1);
    return { height: from + (to - from) * (at - Math.floor(at)) };
  });
}

/**
 * One row of the strip: the day header row, the all-day row and the time
 * grid each draw one, and all three move together.
 */
export function DayStripRow({
  children,
  over,
  pager,
  raisedDay,
}: {
  children: (day: StripDay) => ReactNode;
  /**
   * Drawn over the days, for what spans several. It places itself, with a
   * slot's day `slot * dayWidth` from the left.
   */
  over?: ReactNode;
  pager: Pick<DayPager, "count" | "days" | "dayWidth" | "stripStyle">;
  /** A day drawn over its neighbours, while a task is dragged out of it. */
  raisedDay?: string;
}) {
  const { count, days, dayWidth, stripStyle } = pager;
  const first = days[0]?.slot ?? 0;
  const last = days.at(-1)?.slot ?? 0;
  return (
    // Days are whole pixels wide, so a pane can be a little wider than the
    // days in view: the next day's edge is cut off, not shown.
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
              // Days drawn ahead are off screen: VoiceOver skips them.
              accessibilityElementsHidden={!day.inView}
              importantForAccessibility={
                day.inView ? "auto" : "no-hide-descendants"
              }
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
