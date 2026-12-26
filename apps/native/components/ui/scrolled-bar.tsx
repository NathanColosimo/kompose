import { useHeaderHeight } from "expo-router/react-navigation";
import React from "react";
import type { LayoutChangeEvent } from "react-native";
import { useWindowDimensions, View } from "react-native";
import type { AnimatedRef } from "react-native-reanimated";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScrolledTitle } from "@/components/ui/scrolled-title";
import { useColor } from "@/hooks/use-color";
import { usePageInsets } from "@/lib/page-bar";

/** The bar is whole once the page has scrolled this far under it. */
const FILL_PT = 12;
/**
 * About a line of a page's heading. Over 20 points, linearly, the tops of
 * its letters still ended on a hard line.
 */
const FADE_PT = 36;

/** `color` is an `hsl()` string. */
function fadeGradient(color: string) {
  const stops = [0, 0.2, 0.4, 0.6, 0.8, 1].map((at) => {
    // Smoothstep: no edge where the fade starts or ends.
    const opacity = 1 - at * at * (3 - 2 * at);
    return `${color.replace("hsl(", "hsla(").replace(")", `, ${opacity})`)} ${at * 100}%`;
  });
  return `linear-gradient(to bottom, ${stops.join(", ")})`;
}

/**
 * Render it after the page's scroll view, whose `scrollRef` it follows. The
 * page's own title ends `titleBottom` down the content.
 */
export function ScrolledBar({
  pinned = 0,
  rightButtons = 0,
  scrollRef,
  title,
  titleBottom,
}: {
  /** Points under the bar that hold a pinned line, drawn after this. */
  pinned?: number;
  rightButtons?: number;
  // biome-ignore lint/suspicious/noExplicitAny: any scrollable; Reanimated's own hook takes the same.
  scrollRef: AnimatedRef<any>;
  title?: string;
  titleBottom?: number;
}) {
  const { coveredTop } = usePageInsets();
  const background = useColor("background");
  // A page at its top is scrolled to minus the bar's height.
  const offset = useSharedValue(-coveredTop);
  useScrollOffset(scrollRef, offset);

  const fill = useAnimatedStyle(() => ({
    opacity: interpolate(
      offset.get() + coveredTop,
      [0, FILL_PT],
      [0, 1],
      "clamp"
    ),
  }));

  return (
    <Animated.View
      className="bg-background absolute inset-x-0 top-0"
      pointerEvents="none"
      style={[{ height: coveredTop + pinned }, fill]}
    >
      <View
        className="absolute inset-x-0"
        style={{
          backgroundImage: fadeGradient(background),
          height: FADE_PT,
          top: coveredTop + pinned,
        }}
      />
      {title ? (
        <ScrolledTitle
          offset={offset}
          rightButtons={rightButtons}
          title={title}
          titleBottom={titleBottom ?? 0}
        />
      ) : null}
    </Animated.View>
  );
}

/**
 * A bottom inset that lets a short page scroll its title out under the bar.
 * For a scroll view between a stack's bar and the bottom of the screen.
 */
export function useTitleRoom() {
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [titleBottom, setTitleBottom] = React.useState(0);
  const [contentHeight, setContentHeight] = React.useState(0);
  return {
    bottomInset: Math.max(
      height - headerHeight - insets.bottom + titleBottom - contentHeight,
      0
    ),
    onContentSizeChange: (_width: number, contentHeight: number) =>
      setContentHeight(contentHeight),
    onTitleLayout: (event: LayoutChangeEvent) => {
      const { layout } = event.nativeEvent;
      setTitleBottom(layout.y + layout.height);
    },
    titleBottom,
  };
}
