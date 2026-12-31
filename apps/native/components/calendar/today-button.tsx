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
import Animated, { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColor } from "@/hooks/use-color";
import { EASE_OUT_CSS } from "@/lib/easing";
import { useWorkspaceRole } from "@/lib/layout";

export type TodayWay = "down" | "left" | "right" | "up";

/** The tab bar's glass: its height, and its width with three tabs. */
const TAB_BAR_HEIGHT_PT = 62;
const TAB_BAR_WIDTH_PT = 274;
const SIZE_PT = 48;
const MARGIN_PT = 6;
/** With no tab bar beside it, the button's room from its column's corner. */
const CORNER_PT = 16;

export function useBesideTabBar() {
  // The tab bar is over the screen's bottom inset, at its top.
  const { bottom, right } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // The workspace has no tab bar, and a closed Duo's is down its right edge.
  if (useWorkspaceRole() || right > 0) {
    return { bottom: bottom + CORNER_PT, side: CORNER_PT, size: SIZE_PT };
  }
  // The room beside the tab bar, which is centred.
  const beside = (width - TAB_BAR_WIDTH_PT) / 2;
  const size = Math.min(SIZE_PT, beside - 2 * MARGIN_PT);
  return {
    bottom: bottom - (TAB_BAR_HEIGHT_PT + size) / 2,
    side: (beside - size) / 2,
    size,
  };
}

/** Stays mounted, so a transition starts from where the last one got to. Null `way` hides it. */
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
  const { bottom, side, size } = useBesideTabBar();
  const foreground = useColor("foreground");
  const reducedMotion = useReducedMotion();
  // The way it last pointed, which it keeps while it fades out.
  const [drawnWay, setDrawnWay] = useState<TodayWay>(way ?? "left");
  if (way && way !== drawnWay) {
    setDrawnWay(way);
  }
  const isShown = way !== null;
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
      pointerEvents={isShown ? "box-none" : "none"}
      style={{
        bottom,
        opacity: isShown ? 1 : 0,
        right: side,
        transform: [{ scale: isShown || reducedMotion ? 1 : 0.9 }],
        transitionDuration: isShown ? 180 : 120,
        transitionProperty: ["opacity", "transform"],
        transitionTimingFunction: EASE_OUT_CSS,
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
