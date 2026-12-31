import { useHeaderHeight } from "expo-router/react-navigation";
import React from "react";
import type { LayoutChangeEvent } from "react-native";
import { Platform, useWindowDimensions, View } from "react-native";
import type { AnimatedRef } from "react-native-reanimated";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { hslWithOpacity } from "@/lib/color-mix";
import { useIsInInspector } from "@/lib/layout";
import { MAX_BAR_TEXT_SCALE, useWindowButtonsWidth } from "@/lib/stack-options";

/** The bar is whole once the page has scrolled this far under it. */
const FILL_PT = 12;
/** The title comes in over the heading title's last points under the bar. */
const TITLE_PT = 16;
const BAR_ROW_PT = 44;
/**
 * Where iOS puts the bar's buttons: discs this wide, this far apart, in
 * from the screen's edges by its layout margin, wider on the larger phones.
 */
const BUTTON_PT = 44;
const BUTTON_GAP_PT = 12;
const TITLE_GAP_PT = 8;
const barMargin = (width: number) => (width >= 414 ? 20 : 16);
/**
 * An open iPhone Duo held upright has the bar beside its clock, inside the
 * safe area: the buttons' row starts this far above that area's end, and
 * the clock takes this much of the bar.
 */
const DUO_BAR_ABOVE_PT = 56;
const DUO_CLOCK_PT = 132;
/** The spacers give way before the title, which is cut only at •••. */
const SPACER_SHRINK = 1000;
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
    return `${hslWithOpacity(color, opacity)} ${at * 100}%`;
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
  // oxlint-disable-next-line typescript/no-explicit-any -- any scrollable; Reanimated's own hook takes the same.
  scrollRef: AnimatedRef<any>;
  title?: string;
  titleBottom?: number;
}) {
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const margin = barMargin(useWindowDimensions().width);
  const windowButtonsWidth = useWindowButtonsWidth();
  // The inspector is at the window's right, away from its buttons.
  const beforeBack = useIsInInspector() ? 0 : windowButtonsWidth;
  // Back on the left, `rightButtons` on the right.
  const leading = beforeBack + margin + BUTTON_PT + TITLE_GAP_PT;
  const trailing =
    margin +
    rightButtons * BUTTON_PT +
    Math.max(rightButtons - 1, 0) * BUTTON_GAP_PT +
    TITLE_GAP_PT;
  const background = useColor("background");
  // A page at its top is scrolled to minus the bar's height.
  const offset = useSharedValue(-headerHeight);
  useScrollOffset(scrollRef, offset);
  const isBesideClock = insets.top >= headerHeight;

  const fill = useAnimatedStyle(() => ({
    opacity: interpolate(
      offset.get() + headerHeight,
      [0, FILL_PT],
      [0, 1],
      "clamp"
    ),
  }));
  const titleStyle = useAnimatedStyle(() => {
    const gone = titleBottom ?? 0;
    return {
      opacity: interpolate(
        offset.get() + headerHeight,
        [gone - TITLE_PT, gone],
        [0, 1],
        "clamp"
      ),
    };
  });

  // Android's bar is opaque, and the page starts under it.
  if (Platform.OS === "android") {
    return (
      <View
        className="bg-background absolute inset-x-0 top-0"
        style={{ height: pinned }}
      />
    );
  }

  return (
    <Animated.View
      className="bg-background absolute inset-x-0 top-0"
      pointerEvents="none"
      style={[{ height: headerHeight + pinned }, fill]}
    >
      <View
        className="absolute inset-x-0"
        style={{
          backgroundImage: fadeGradient(background),
          height: FADE_PT,
          top: headerHeight + pinned,
        }}
      />
      {title ? (
        <Animated.View
          // The native bar's buttons are VoiceOver's; the heading has the title.
          accessibilityElementsHidden
          className="absolute left-0 flex-row items-center"
          style={[
            {
              height: BAR_ROW_PT,
              paddingLeft: leading,
              paddingRight: trailing,
              right: isBesideClock ? DUO_CLOCK_PT : 0,
              top: insets.top - (isBesideClock ? DUO_BAR_ABOVE_PT : 0),
            },
            titleStyle,
          ]}
        >
          {/* As iOS sets a bar's title: centred on the screen while it
              fits, then over all the room between the buttons. */}
          <TitleSpacer basis={trailing - leading} />
          <Text
            className="font-sans-medium shrink text-[17px]"
            maxFontSizeMultiplier={MAX_BAR_TEXT_SCALE}
            numberOfLines={1}
          >
            {title}
          </Text>
          <TitleSpacer basis={leading - trailing} />
        </Animated.View>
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
    onContentSizeChange: (_width: number, newHeight: number) =>
      setContentHeight(newHeight),
    onTitleLayout: (event: LayoutChangeEvent) => {
      const { layout } = event.nativeEvent;
      setTitleBottom(layout.y + layout.height);
    },
    titleBottom,
  };
}

function TitleSpacer({ basis }: { basis: number }) {
  return (
    <View
      style={{
        flexBasis: Math.max(basis, 0),
        flexGrow: 1,
        flexShrink: SPACER_SHRINK,
      }}
    />
  );
}
