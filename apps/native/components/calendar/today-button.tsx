import { Button, Host, HStack, Image, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  buttonBorderShape,
  buttonStyle,
  frame,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useState } from "react";
import { useWindowDimensions } from "react-native";
import Animated, {
  cubicBezier,
  useReducedMotion,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColor } from "@/hooks/use-color";

/** Which way today is from what is on screen. */
export type TodayWay = "down" | "left" | "right" | "up";

/** The tab bar's glass: its height, and its width with three tabs. */
const TAB_BAR_HEIGHT_PT = 62;
const TAB_BAR_WIDTH_PT = 274;
/** The button's width and height, where the screen has the room. */
const SIZE_PT = 48;
/** The least room between the button and the tab bar, and the screen's edge. */
const MARGIN_PT = 6;
const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);

/**
 * Goes to today: a round glass button in the tab bar's row, to the bar's
 * right, where iOS puts a search button beside a tab bar. On screen only
 * while today is out of view (`way` is then where today is, and null hides
 * it). It shows today's date in a calendar, and a chevron on the side today
 * is on says which way the calendar will go.
 *
 * It was a pill that said "Today", centred over the tab bar, and it sat on
 * the titles of the blocks and rows under it. In the bar's row it covers
 * nothing the bar's own row doesn't, and what clears the bar clears it.
 *
 * The button is SwiftUI's glass, the tab bar's own material, in a
 * Reanimated view that fades and grows it in and out. It stays mounted, so
 * the transition starts from where the last one got to.
 */
export function TodayButton({
  day,
  onPress,
  way,
}: {
  /** Today's day of the month, which the button shows. */
  day: number;
  onPress: () => void;
  way: TodayWay | null;
}) {
  // The tab bar is over the screen's bottom inset, at its top.
  const { bottom } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const foreground = useColor("foreground");
  const reducedMotion = useReducedMotion();
  // The way it last pointed, which it keeps while it fades out.
  const [drawnWay, setDrawnWay] = useState<TodayWay>(way ?? "left");
  if (way && way !== drawnWay) {
    setDrawnWay(way);
  }
  const isShown = way !== null;
  // The room beside the tab bar, which is centred.
  const beside = (width - TAB_BAR_WIDTH_PT) / 2;
  const size = Math.min(SIZE_PT, beside - 2 * MARGIN_PT);
  const chevron = (
    <Image
      color={foreground}
      size={9}
      systemName={`chevron.${drawnWay}` as const}
    />
  );
  const isBefore = drawnWay === "left" || drawnWay === "up";
  const Row = drawnWay === "left" || drawnWay === "right" ? HStack : VStack;
  return (
    <Animated.View
      accessibilityElementsHidden={!isShown}
      className="absolute"
      importantForAccessibility={isShown ? "auto" : "no-hide-descendants"}
      pointerEvents={isShown ? "box-none" : "none"}
      style={{
        bottom: bottom - (TAB_BAR_HEIGHT_PT + size) / 2,
        opacity: isShown ? 1 : 0,
        right: (beside - size) / 2,
        transform: [{ scale: isShown || reducedMotion ? 1 : 0.9 }],
        // Out faster than in.
        transitionDuration: isShown ? 180 : 120,
        transitionProperty: ["opacity", "transform"],
        transitionTimingFunction: EASE_OUT,
      }}
    >
      <Host matchContents>
        <Button
          modifiers={[
            buttonStyle("glass"),
            buttonBorderShape("circle"),
            tint(foreground),
            accessibilityLabel("Go to today"),
          ]}
          onPress={onPress}
        >
          <Row
            modifiers={[frame({ height: size - 14, width: size - 14 })]}
            spacing={1}
          >
            {isBefore ? chevron : null}
            <Image
              color={foreground}
              size={18}
              systemName={`${day}.calendar` as "1.calendar"}
            />
            {isBefore ? null : chevron}
          </Row>
        </Button>
      </Host>
    </Animated.View>
  );
}
