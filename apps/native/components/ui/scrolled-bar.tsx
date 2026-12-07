import { useHeaderHeight } from "expo-router/react-navigation";
import { StyleSheet } from "react-native";
import type { AnimatedRef, SharedValue } from "react-native-reanimated";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
} from "react-native-reanimated";
import { Text } from "@/components/ui/text";

/** The bar is whole once the page has scrolled this far under it. */
const FILL_PT = 12;
/** The title comes in over the heading's last points under the bar. */
const TITLE_PT = 16;
/**
 * A heading's first line, which names the page: once it is under the bar,
 * the bar shows the title, though the rest of a wrapped heading is still in
 * view.
 */
const FIRST_LINE_PT = 44;
/** The row of the bar that holds its buttons. */
const BAR_ROW_PT = 44;
/** Room for the widest set of buttons beside the title: ••• and ✓. */
const BUTTONS_WIDTH = 132;

/**
 * The top edge of a page pushed on a stack, whose native bar has no
 * background so the page's heading can be the first thing on it. Once
 * anything has scrolled under the bar, the bar takes the page's colour down
 * to the bottom of its buttons, with a hairline; nothing shows between the
 * buttons or behind the clock. With a `title`, the bar shows it in small
 * type once the page's own heading (`headingHeight` tall, at the top of the
 * content) has scrolled out, as a UIKit large title does when it collapses,
 * or the first line of a heading that wraps.
 *
 * Render it after the page's scroll view, whose `scrollRef` it follows. It
 * is drawn from the scroll offset on the UI thread and starts clear, so it
 * doesn't show while a page slides in. iOS's own "hard" scroll edge was
 * tried first: it draws its band on a page that hasn't scrolled too, in a
 * lighter colour than the page.
 */
export function ScrolledBar({
  headingHeight,
  scrollRef,
  title,
}: {
  headingHeight?: SharedValue<number>;
  // biome-ignore lint/suspicious/noExplicitAny: any scrollable; Reanimated's own hook takes the same.
  scrollRef: AnimatedRef<any>;
  title?: string;
}) {
  const headerHeight = useHeaderHeight();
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
    const gone = Math.min(headingHeight?.get() ?? 0, FIRST_LINE_PT);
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
      className="border-border bg-background absolute inset-x-0 top-0"
      pointerEvents="none"
      style={[
        { borderBottomWidth: StyleSheet.hairlineWidth, height: headerHeight },
        fill,
      ]}
    >
      {title ? (
        <Animated.View
          // The native bar's buttons are VoiceOver's; the heading has the title.
          accessibilityElementsHidden
          className="absolute inset-x-0 bottom-0 items-center justify-center"
          importantForAccessibility="no-hide-descendants"
          style={[
            { height: BAR_ROW_PT, paddingHorizontal: BUTTONS_WIDTH },
            titleStyle,
          ]}
        >
          <Text className="font-sans-medium text-[17px]" numberOfLines={1}>
            {title}
          </Text>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
