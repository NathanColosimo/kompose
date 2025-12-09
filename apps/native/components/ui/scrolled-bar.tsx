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
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";

/** The bar is whole once the page has scrolled this far under it. */
const FILL_PT = 12;
/** The title comes in over the heading title's last points under the bar. */
const TITLE_PT = 16;
/** The row at the top of the bar that holds its buttons, under the clock. */
const BAR_ROW_PT = 44;
/**
 * Where iOS puts the bar's buttons: discs this wide, this far apart, in
 * from the screen's edges by its layout margin, which is wider on the
 * larger phones. The title keeps `TITLE_GAP_PT` from them.
 */
const BUTTON_PT = 44;
const BUTTON_GAP_PT = 12;
const TITLE_GAP_PT = 8;
const barMargin = (width: number) => (width >= 414 ? 20 : 16);
/**
 * The spacer that centres the title on the screen gives way this much
 * more readily than the title does, so a long title first takes the room
 * up to ••• and only then is cut.
 */
const SPACER_SHRINK = 1000;
/**
 * Under the bar, what scrolls fades out over about a line of a page's
 * heading, slowly at both ends: a heading's letters fade away instead of
 * ending on a line. Over 20 points, linearly, the tops of its letters
 * still ended on a hard line.
 */
const FADE_PT = 36;
const FADE = [0, 0.2, 0.4, 0.6, 0.8, 1].map((at) => ({
  at,
  // Smoothstep: no edge where the fade starts or ends.
  opacity: 1 - at * at * (3 - 2 * at),
}));

/** The page's `hsl()` colour along the fade, solid to clear. */
function fadeGradient(color: string) {
  const stops = FADE.map(
    ({ at, opacity }) =>
      `${color.replace("hsl(", "hsla(").replace(")", `, ${opacity})`)} ${at * 100}%`
  );
  return `linear-gradient(to bottom, ${stops.join(", ")})`;
}

/**
 * The top edge of a page pushed on a stack, whose native bar has no
 * background so the page's heading can be the first thing on it. Once
 * anything has scrolled under the bar, the bar takes the page's colour down
 * to its foot, and what scrolls fades out over the points under that
 * (`FADE_PT`): nothing shows between the buttons or behind the clock, and
 * a line halfway under the bar isn't cut through its letters. With a
 * `title`, the bar shows it in small type on the buttons' row once the
 * page's own title (ending `titleBottom` down the content) has scrolled
 * out, as a UIKit large title does when it collapses. Shown while lines of
 * a long title were still under it, the bar said the title twice. A page
 * that holds little gets the room to scroll its title out
 * (`useTitleRoom`).
 *
 * Render it after the page's scroll view, whose `scrollRef` it follows. It
 * is drawn from the scroll offset on the UI thread and starts clear, so it
 * doesn't show while a page slides in. iOS's own "hard" scroll edge was
 * tried first: it draws its band on a page that hasn't scrolled too, in a
 * lighter colour than the page.
 */
export function ScrolledBar({
  rightButtons = 0,
  scrollRef,
  title,
  titleBottom,
}: {
  /** How many buttons the bar has on its right (✓, or ••• and ✓). */
  rightButtons?: number;
  // biome-ignore lint/suspicious/noExplicitAny: any scrollable; Reanimated's own hook takes the same.
  scrollRef: AnimatedRef<any>;
  title?: string;
  titleBottom?: number;
}) {
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const margin = barMargin(useWindowDimensions().width);
  // Back on the left, `rightButtons` on the right.
  const leading = margin + BUTTON_PT + TITLE_GAP_PT;
  const trailing =
    margin +
    rightButtons * BUTTON_PT +
    Math.max(rightButtons - 1, 0) * BUTTON_GAP_PT +
    TITLE_GAP_PT;
  const background = useColor("background");
  // A page at its top is scrolled to minus the bar's height.
  const offset = useSharedValue(-headerHeight);
  useScrollOffset(scrollRef, offset);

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

  return (
    <Animated.View
      className="bg-background absolute inset-x-0 top-0"
      pointerEvents="none"
      style={[{ height: headerHeight }, fill]}
    >
      <View
        className="absolute inset-x-0"
        style={{
          backgroundImage: fadeGradient(background),
          height: FADE_PT,
          top: headerHeight,
        }}
      />
      {title ? (
        <Animated.View
          // The native bar's buttons are VoiceOver's; the heading has the title.
          accessibilityElementsHidden
          className="absolute inset-x-0 flex-row items-center"
          importantForAccessibility="no-hide-descendants"
          style={[
            {
              height: BAR_ROW_PT,
              paddingLeft: leading,
              paddingRight: trailing,
              top: insets.top,
            },
            titleStyle,
          ]}
        >
          {/* As iOS sets a bar's title: centred on the screen while it
              fits, then over all the room between the buttons. */}
          <TitleSpacer basis={trailing - leading} />
          <Text
            className="font-sans-medium shrink text-[17px]"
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
 * Room under a page's content, as a bottom inset, so that however little
 * the page holds, its title (`onTitleLayout`) can scroll fully under the
 * bar and the bar show it (`ScrolledBar`'s `titleBottom`). A short page
 * with a long title couldn't scroll it out: its last line stayed in the
 * fade and the bar never got the title. For a scroll view between a stack's
 * bar and the bottom of the screen; a page longer than the title needs
 * gets none.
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

/** Room beside the bar's title that makes up for the wider side's buttons. */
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
