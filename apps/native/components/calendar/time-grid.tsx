import type { ReactElement, ReactNode } from "react";
import { createContext, useLayoutEffect, useState } from "react";
import type {
  NativeScrollEvent,
  NativeSyntheticEvent,
  RefreshControlProps,
} from "react-native";
import { View } from "react-native";
import { GestureDetector, usePinchGesture } from "react-native-gesture-handler";
import type { AnimatedRef, SharedValue } from "react-native-reanimated";
import Animated, {
  scrollTo,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useScrollOffset,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

/** The first of the hours on screen, in points from midnight, on the UI thread. */
export const HoursTopContext = createContext<SharedValue<number> | null>(null);

/** Until midnight is above the tab bar, which covers the viewport's last `tabBarHeight` points. */
export function furthestScrollTop(
  hourHeight: number,
  viewportHeight: number,
  tabBarHeight: number
): number {
  "worklet";
  return Math.max(0, 24 * hourHeight - viewportHeight + tabBarHeight);
}

/** Where the grid is brought to, as far as its ends let it. */
export interface GridPlace {
  animated: boolean;
  y: number;
}

/** A pinch takes an hour's height between these, in points. */
const MIN_HOUR_HEIGHT_PT = 40;
const MAX_HOUR_HEIGHT_PT = 120;

/** Where a pinch has taken the grid: the scroll keeps the hour under the fingers there. */
interface Zoom {
  hourHeight: number;
  scrollTop: number;
}

/**
 * The rows over the hours cover the grid's top, so a row that grows covers
 * more of it and moves no hour.
 *
 * A pinch only transforms the laid-out grid. On release the screen has to
 * draw a new `TimeGrid` (a new `key`) at `onZoom`'s height and scroll, and
 * leave `scrollTop` alone until it has.
 */
export function TimeGrid({
  children,
  hourHeight,
  initialScrollTop,
  onScroll,
  onZoom,
  place,
  refreshControl,
  rowsHeight,
  scrollEnabled,
  scrollRef,
  scrollTop,
  viewportHeight,
}: {
  /** The grid, 24 hours tall. */
  children: ReactNode;
  /** The height the grid is laid out at. */
  hourHeight: number;
  /** How far the grid starts scrolled; read once, as it is laid out. */
  initialScrollTop: () => number;
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onZoom: (hourHeight: number, scrollTop: number) => void;
  /** Null once you scroll. */
  place: SharedValue<GridPlace | null>;
  refreshControl: ReactElement<RefreshControlProps>;
  /** How much of the grid's top the rows cover. */
  rowsHeight: SharedValue<number>;
  scrollEnabled: boolean;
  scrollRef: AnimatedRef<Animated.ScrollView>;
  /** Set to how far the grid is scrolled, in points from midnight. */
  scrollTop: SharedValue<number>;
  /** Set to the height of the grid's part on screen. */
  viewportHeight: SharedValue<number>;
}) {
  // The grid runs under the tab bar, which the bottom inset is as tall as;
  // the day's last hour scrolls clear of it.
  const { bottom: tabBarHeight } = useSafeAreaInsets();
  // Kept as it was first given: a new `contentOffset` would scroll the grid.
  const [contentOffset] = useState(() => ({ x: 0, y: initialScrollTop() }));
  useScrollOffset(scrollRef, scrollTop);
  const hoursTop = useDerivedValue(() => scrollTop.get() + rowsHeight.get());
  const animatedProps = useAnimatedProps(() => ({
    contentInset: { bottom: tabBarHeight, top: rowsHeight.get() },
  }));
  // `scrollTop` follows scroll events only. Set here, once this grid has
  // replaced the last one: set sooner, the outgoing grid read the new
  // offset against its own scroll and drew other hours until this one came.
  useLayoutEffect(() => {
    scrollTop.set(contentOffset.y);
  }, [contentOffset, scrollTop]);
  // Again as its ends move: iOS lays out the bars only once the tab is shown,
  // and until then a grid that's too tall stops short of a place near midnight.
  useAnimatedReaction(
    () => {
      const to = place.get();
      if (!to || viewportHeight.get() === 0) {
        return null;
      }
      const furthest = furthestScrollTop(
        hourHeight,
        viewportHeight.get(),
        tabBarHeight
      );
      return { to, y: Math.max(-rowsHeight.get(), Math.min(to.y, furthest)) };
    },
    (next, last) => {
      if (!next || (next.to === last?.to && next.y === last.y)) {
        return;
      }
      if (!next.to.animated) {
        // The grid can have stopped there by itself, which sends no event.
        scrollTop.set(next.y);
      }
      scrollTo(scrollRef, 0, next.y, next.to.animated);
    }
  );
  // Set from a pinch's first move until the new grid replaces this one.
  const zoom = useSharedValue<Zoom | null>(null);
  const pinchStartHeight = useSharedValue(hourHeight);
  /** The time under the fingers when the pinch began, in hours from midnight. */
  const anchorHour = useSharedValue(0);

  const pinch = usePinchGesture({
    onActivate: (event) => {
      "worklet";
      place.set(null);
      // A second pinch before the new grid is drawn goes on from the first.
      const from = zoom.get() ?? { hourHeight, scrollTop: scrollTop.get() };
      pinchStartHeight.set(from.hourHeight);
      anchorHour.set((from.scrollTop + event.focalY) / from.hourHeight);
    },
    onDeactivate: () => {
      "worklet";
      const to = zoom.get();
      if (to) {
        scheduleOnRN(onZoom, to.hourHeight, to.scrollTop);
      }
    },
    onUpdate: (event) => {
      "worklet";
      const height = Math.min(
        Math.max(pinchStartHeight.get() * event.scale, MIN_HOUR_HEIGHT_PT),
        MAX_HOUR_HEIGHT_PT
      );
      // The anchor hour stays under the fingers, as far as the grid's ends
      // let it scroll.
      zoom.set({
        hourHeight: height,
        scrollTop: Math.min(
          Math.max(anchorHour.get() * height - event.focalY, -rowsHeight.get()),
          furthestScrollTop(height, viewportHeight.get(), tabBarHeight)
        ),
      });
    },
  });

  const zoomStyle = useAnimatedStyle(() => {
    const to = zoom.get();
    if (!to) {
      return { transform: [{ translateY: 0 }, { scaleY: 1 }] };
    }
    const scale = to.hourHeight / hourHeight;
    // Drawn where a grid laid out at the new height and scrolled to its
    // place would be, wherever this one is scrolled (two fingers scroll it
    // too). The scale is about the grid's middle, 12 hours down.
    return {
      transform: [
        {
          translateY:
            scrollTop.get() - to.scrollTop - 12 * hourHeight * (1 - scale),
        },
        { scaleY: scale },
      ],
    };
  });

  return (
    <GestureDetector gesture={pinch}>
      <View
        className="absolute inset-0"
        onLayout={(event) =>
          viewportHeight.set(event.nativeEvent.layout.height)
        }
      >
        <Animated.ScrollView
          animatedProps={animatedProps}
          className="flex-1"
          contentOffset={contentOffset}
          keyboardShouldPersistTaps="handled"
          onScroll={onScroll}
          onScrollBeginDrag={() => place.set(null)}
          ref={scrollRef}
          refreshControl={refreshControl}
          scrollEnabled={scrollEnabled}
          scrollEventThrottle={16}
          // iOS scrolls to the top on a tap in the navigation bar, which
          // here would jump the day to midnight.
          scrollsToTop={false}
          // A new `contentInset` comes after the scroll that counts on it, which
          // React Native would stop at the old one.
          scrollToOverflowEnabled
        >
          <Animated.View className="flex-row" style={zoomStyle}>
            <HoursTopContext value={hoursTop}>{children}</HoursTopContext>
          </Animated.View>
        </Animated.ScrollView>
      </View>
    </GestureDetector>
  );
}
