import { useHeaderHeight } from "expo-router/react-navigation";
import { useWindowDimensions, View } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  interpolate,
  useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "@/components/ui/text";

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
/** The spacers give way before the title, which is cut only at •••. */
const SPACER_SHRINK = 1000;

/** The page's title, in the bar once the heading has scrolled under it. */
export function ScrolledTitle({
  offset,
  rightButtons,
  title,
  titleBottom,
}: {
  offset: SharedValue<number>;
  rightButtons: number;
  title: string;
  titleBottom: number;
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
  const titleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      offset.get() + headerHeight,
      [titleBottom - TITLE_PT, titleBottom],
      [0, 1],
      "clamp"
    ),
  }));

  return (
    <Animated.View
      // The native bar's buttons are VoiceOver's; the heading has the title.
      accessibilityElementsHidden
      className="absolute inset-x-0 flex-row items-center"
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
      <Text className="font-sans-medium shrink text-[17px]" numberOfLines={1}>
        {title}
      </Text>
      <TitleSpacer basis={leading - trailing} />
    </Animated.View>
  );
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
