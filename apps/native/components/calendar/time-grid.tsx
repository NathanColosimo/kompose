import type { ReactElement, ReactNode } from "react";
import { createContext, useRef, useState } from "react";
import type {
  NativeScrollEvent,
  NativeSyntheticEvent,
  RefreshControlProps,
} from "react-native";
import { View } from "react-native";
import { GestureDetector, usePinchGesture } from "react-native-gesture-handler";
import type { AnimatedRef, SharedValue } from "react-native-reanimated";
import Animated, {
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

/**
 * How far the grid a block is in is scrolled, in points from midnight, for
 * what follows the scroll on the UI thread (a long block's pinned title).
 */
export const GridScrollTopContext = createContext<SharedValue<number> | null>(
  null
);

/**
 * How far a grid with hours `hourHeight` points tall scrolls, in a part of
 * the screen `viewportHeight` tall whose last `tabBarHeight` points are
 * under the tab bar: until midnight is above the bar.
 */
export function furthestScrollTop(
  hourHeight: number,
  viewportHeight: number,
  tabBarHeight: number
): number {
  "worklet";
  return Math.max(0, 24 * hourHeight - viewportHeight + tabBarHeight);
}

/** A pinch takes an hour's height between these, in points. */
const MIN_HOUR_HEIGHT_PT = 40;
const MAX_HOUR_HEIGHT_PT = 120;

/** Where a pinch has taken the grid: an hour's height, and the scroll that keeps the hour under the fingers there. */
interface Zoom {
  hourHeight: number;
  scrollTop: number;
}

/**
 * The time grid's scroller, which a pinch zooms between 40 and 120 points
 * an hour around the hour under the fingers.
 *
 * The blocks are laid out in JavaScript (which text fits a block depends on
 * its height), too slow to redo on every frame of a pinch. So a pinch only
 * transforms the laid-out grid, on the UI thread: stretched to the new hour
 * height and moved to where it would be scrolled. On release `onZoom` gets
 * the new height and scroll, and the screen draws a new `TimeGrid` (under a
 * new `key`) laid out at them, which takes the stretched one's place in one
 * commit: it starts at its own height with no transform, so nothing moves.
 */
export function TimeGrid({
  children,
  hourHeight,
  initialScrollTop,
  onScroll,
  onZoom,
  refreshControl,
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
  /** A pinch ended: draw a new grid at this height, scrolled this far. */
  onZoom: (hourHeight: number, scrollTop: number) => void;
  refreshControl: ReactElement<RefreshControlProps>;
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
  // Where the user last scrolled to. A taller pane (an iPad turned upright)
  // can show the whole day only by scrolling up, which iOS does; this puts
  // the grid back when the pane is turned or resized again.
  const scrolledTo = useRef(contentOffset.y);
  const laidOutWidth = useRef(0);
  const keepScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrolledTo.current = event.nativeEvent.contentOffset.y;
  };
  // Set from a pinch's first move until the new grid replaces this one.
  const zoom = useSharedValue<Zoom | null>(null);
  const pinchStartHeight = useSharedValue(hourHeight);
  /** The time under the fingers when the pinch began, in hours from midnight. */
  const anchorHour = useSharedValue(0);

  const pinch = usePinchGesture({
    onActivate: (event) => {
      "worklet";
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
          Math.max(anchorHour.get() * height - event.focalY, 0),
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
        className="flex-1"
        onLayout={(event) => {
          const { height, width } = event.nativeEvent.layout;
          viewportHeight.set(height);
          if (laidOutWidth.current !== 0 && laidOutWidth.current !== width) {
            scrollRef.current?.scrollTo({
              animated: false,
              y: scrolledTo.current,
            });
          }
          laidOutWidth.current = width;
        }}
      >
        <Animated.ScrollView
          className="flex-1"
          contentInset={{ bottom: tabBarHeight }}
          contentOffset={contentOffset}
          onMomentumScrollEnd={keepScroll}
          onScroll={onScroll}
          onScrollEndDrag={keepScroll}
          ref={scrollRef}
          refreshControl={refreshControl}
          scrollEnabled={scrollEnabled}
          scrollEventThrottle={16}
          // iOS scrolls to the top on taps in the navigation bar, which
          // here would jump the day to midnight whenever a header control
          // is used.
          scrollsToTop={false}
        >
          <Animated.View className="flex-row" style={zoomStyle}>
            <GridScrollTopContext value={scrollTop}>
              {children}
            </GridScrollTopContext>
          </Animated.View>
        </Animated.ScrollView>
      </View>
    </GestureDetector>
  );
}
