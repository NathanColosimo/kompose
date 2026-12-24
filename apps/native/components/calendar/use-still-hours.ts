import type { RefObject } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import type { SharedValue } from "react-native-reanimated";

/**
 * Keeps the hours where they are on the screen when the rows over them grow
 * or shrink, with a day's numbers, late all-day events or a jump to another
 * day. Returns how far the hours go up under the rows in the drawing that
 * makes those taller. The next drawing scrolls by as much instead: together
 * in one, the scroll could come a frame after the rows.
 */
export function useStillHours({
  areHoursTaken,
  onScrolled,
  place,
  rowsHeight,
  scrollOffset,
  scrollTop,
}: {
  /**
   * The hours are still being brought to now, or a block is held, which is
   * kept at its hour by the scroll it was taken at. They move with the rows.
   */
  areHoursTaken: boolean;
  onScrolled: (offset: number) => void;
  /** Another one, by a page turned or a scroll asked for, moves the hours. */
  place: string;
  rowsHeight: number;
  /** The scroll as JavaScript last heard of it. */
  scrollOffset: RefObject<number>;
  /** The scroll on the screen. */
  scrollTop: SharedValue<number>;
}) {
  const [scrolledFor, setScrolledFor] = useState({ place, rowsHeight });
  const isDifferent =
    scrolledFor.place !== place || scrolledFor.rowsHeight !== rowsHeight;
  const isLate = isDifferent && scrolledFor.place === place && !areHoursTaken;
  if (isDifferent && !isLate) {
    setScrolledFor({ place, rowsHeight });
  }
  const grown = isLate ? rowsHeight - scrolledFor.rowsHeight : 0;
  const scrolledFrom = useRef<number>(null);
  useLayoutEffect(() => {
    if (grown === 0) {
      return;
    }
    const scroll = () => {
      // Apart, the hours are moving, and what JavaScript heard is up to 0.1 s
      // old: scrolled from there, they jumped back. Unless the last scroll
      // from here is still to come: another change can follow within 40 ms.
      const onScreen = scrollTop.get();
      const isAtRest =
        Math.abs(onScreen - scrollOffset.current) < 1 ||
        onScreen === scrolledFrom.current;
      scrolledFrom.current = isAtRest ? onScreen : null;
      const offset = scrollOffset.current + grown;
      // Else, and where midnight would leave the top, they move with the rows.
      if (isAtRest && offset >= 0) {
        onScrolled(offset);
      }
      setScrolledFor({ place, rowsHeight });
    };
    if (Platform.OS !== "android") {
      scroll();
      return;
    }
    // Android shows two drawings made in one frame as one. On iOS, a frame
    // later was too late for a flick, which jumped back or stopped.
    const frame = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(frame);
  }, [grown, onScrolled, place, rowsHeight, scrollOffset, scrollTop]);
  return grown;
}
