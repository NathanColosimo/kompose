import type { LucideIcon } from "lucide-react-native";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
} from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { EASE_OUT_CSS } from "@/lib/easing";
import { RoundButton } from "./round-button";
import type * as Ios from "./today-button";

/** The tab bar takes the whole width, and a screen ends at its top. */
export const useBesideTabBar: typeof Ios.useBesideTabBar = () => ({
  bottom: 16,
  side: 16,
  size: 48,
});

const CHEVRONS: Record<Ios.TodayWay, LucideIcon> = {
  down: ChevronDown,
  left: ChevronLeft,
  right: ChevronRight,
  up: ChevronUp,
};

/** Fades and grows as the one on iOS does. */
export const TodayButton: typeof Ios.TodayButton = ({ day, onPress, way }) => {
  const { bottom, side, size } = useBesideTabBar();
  const reducedMotion = useReducedMotion();
  const [drawnWay, setDrawnWay] = useState<Ios.TodayWay>(way ?? "left");
  if (way && way !== drawnWay) {
    setDrawnWay(way);
  }
  const isShown = way !== null;
  const chevron = <Icon as={CHEVRONS[drawnWay]} size={11} strokeWidth={3} />;
  const isBefore = drawnWay === "left" || drawnWay === "up";
  const isRow = drawnWay === "left" || drawnWay === "right";
  return (
    <Animated.View
      aria-hidden={!isShown}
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
      <RoundButton label="Go to today" onPress={onPress} size={size}>
        <View className={isRow ? "flex-row items-center" : "items-center"}>
          {isBefore ? chevron : null}
          <View className="border-foreground size-5 items-center justify-center rounded-[5px] border-[1.5px]">
            <Text
              // Not `maxFontSizeMultiplier`: Android scales the line's height
              // past it, and the number sank to the box's edge.
              allowFontScaling={false}
              className="font-sans-semibold text-[10px] leading-[13px]"
            >
              {day}
            </Text>
          </View>
          {isBefore ? null : chevron}
        </View>
      </RoundButton>
    </Animated.View>
  );
};
