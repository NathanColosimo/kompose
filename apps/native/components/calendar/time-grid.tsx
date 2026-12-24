import type { ReactElement, ReactNode } from "react";
import {
  createContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  NativeScrollEvent,
  NativeSyntheticEvent,
  RefreshControlProps,
} from "react-native";
import { Platform, View } from "react-native";
import { GestureDetector, usePinchGesture } from "react-native-gesture-handler";
import type { AnimatedRef, SharedValue } from "react-native-reanimated";
import Animated, {
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { usePaneSize } from "@/lib/layout";

/** How far the grid is scrolled, in points from midnight, on the UI thread. */
export const GridScrollTopContext = createContext<SharedValue<number> | null>(
  null
);

/** Until midnight is above the tab bar, which covers the viewport's last `tabBarHeight` points. */
export function furthestScrollTop(
  hourHeight: number,
  viewportHeight: number,
  tabBarHeight: number
): number {
  "worklet";
  return Math.max(0, 24 * hourHeight - viewportHeight + tabBarHeight);
}

/** `now`, in hours, in the middle of the hours in view, as far as the day's ends let it. */
export function nowScrollTop(
  now: number,
  hourHeight: number,
  viewportHeight: number,
  tabBarHeight: number
): number {
  const middle = now * hourHeight - (viewportHeight - tabBarHeight) / 2;
  const end = furthestScrollTop(hourHeight, viewportHeight, tabBarHeight);
  return Math.min(Math.max(middle, 0), end);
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
 * A pinch only transforms the laid-out grid. On release the screen has to
 * draw a new `TimeGrid` (a new `key`) at `onZoom`'s height and scroll, and
 * leave `scrollTop` alone until it has.
 */
export function TimeGrid({
  children,
  hourHeight,
  isUnseen,
  offset,
  onScroll,
  onZoom,
  refreshControl,
  scrollEnabled,
  scrollRef,
  scrollTop,
  underRows,
  viewportHeight,
}: {
  /** The grid, 24 hours tall. */
  children: ReactNode;
  /** The height the grid is laid out at. */
  hourHeight: number;
  /** While it is, `offset` and the bars and rows around the grid can change. */
  isUnseen: boolean;
  /** Where the grid starts scrolled to. A new one scrolls it in the frame drawn with it. */
  offset: number;
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onZoom: (hourHeight: number, scrollTop: number) => void;
  refreshControl: ReactElement<RefreshControlProps>;
  scrollEnabled: boolean;
  scrollRef: AnimatedRef<Animated.ScrollView>;
  /** Set to how far the grid is scrolled, in points from midnight. */
  scrollTop: SharedValue<number>;
  /** How far the grid goes up under the rows over it (`useStillHours`). */
  underRows: number;
  /** Set to the height of the grid's part on screen. */
  viewportHeight: SharedValue<number>;
}) {
  // The grid runs under the tab bar, which the bottom inset is as tall as;
  // the day's last hour scrolls clear of it.
  const { bottom: tabBarHeight } = useSafeAreaInsets();
  const contentOffset = useMemo(() => ({ x: 0, y: offset }), [offset]);
  const firstOffset = useRef(offset);
  // `offset` can be for bars and rows that aren't laid out yet, and iOS
  // scrolls one past the end back. There's room for it until it fits, then
  // never again: a later scroll, or a turned iPad, would end up in the room.
  const { height: paneHeight } = usePaneSize();
  const [openingHeight, setOpeningHeight] = useState<number | null>(paneHeight);
  const openingRoom =
    openingHeight === null
      ? 0
      : Math.max(
          0,
          offset - furthestScrollTop(hourHeight, openingHeight, tabBarHeight)
        );
  // Under 10 points is as near as `useOpeningOffset` gets with large text.
  const hasOpened = openingHeight === null;
  if (!(isUnseen || hasOpened) && openingRoom < 10) {
    setOpeningHeight(null);
  }
  useScrollOffset(scrollRef, scrollTop);
  // `scrollTop` follows scroll events only. Set here, once this grid has
  // replaced the last one: set sooner, the outgoing grid read the new
  // offset against its own scroll and drew other hours until this one came.
  // Again once there's no room: iOS takes it away before it makes the grid as
  // small as the bars and rows leave it, and scrolls the hours back.
  useLayoutEffect(() => {
    scrollTop.set(offset);
    if (hasOpened || offset !== firstOffset.current) {
      // Stops a fling, which a new `contentOffset` doesn't.
      scrollRef.current?.scrollTo({ animated: false, y: offset });
    }
  }, [hasOpened, offset, scrollRef, scrollTop]);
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
        onLayout={({ nativeEvent: { layout } }) => {
          viewportHeight.set(layout.height);
          setOpeningHeight((height) =>
            height === null ? null : layout.height
          );
        }}
        style={{ marginTop: -underRows }}
      >
        <Animated.ScrollView
          className="flex-1"
          // Android scrolls before it lays out, so at the day's end the grid
          // needs the room for the next drawing's scroll now, or stops short.
          // With it, iOS drew the hours elsewhere for a frame.
          contentContainerStyle={{
            paddingBottom:
              Platform.OS === "android" ? Math.max(0, underRows) : 0,
          }}
          contentInset={{ bottom: tabBarHeight + openingRoom }}
          contentOffset={contentOffset}
          onScroll={onScroll}
          ref={scrollRef}
          refreshControl={refreshControl}
          scrollEnabled={scrollEnabled}
          scrollEventThrottle={16}
          // iOS scrolls to the top on a tap in the navigation bar, which
          // here would jump the day to midnight.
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
