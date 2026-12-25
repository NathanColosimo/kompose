import { Check } from "lucide-react-native";
import React from "react";
import type { Insets, ViewProps, ViewStyle } from "react-native";
import { GestureDetector, useTapGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useColor } from "@/hooks/use-color";
import { cn } from "@/lib/utils";
import { BORDER_RADIUS } from "@/theme/globals";

interface CheckboxProps
  extends Omit<ViewProps, "children" | "hitSlop" | "style"> {
  /**
   * The tap asks first and may be cancelled, so the circle waits for
   * `checked` to change rather than drawing the tap.
   */
  asks?: boolean;
  checked: boolean;
  color?: string;
  disabled?: boolean;
  className?: string;
  /** Past the top of its row, it would take taps from the row above. */
  hitSlop?: Insets;
  /** It only shows, and takes no taps. */
  inert?: boolean;
  /**
   * No place: that goes on a view around it. A gesture's view that isn't at
   * its detector's corner has no `hitSlop` left of it or above it on Android.
   */
  style?: Pick<ViewStyle, "paddingBottom" | "paddingTop">;
  onCheckedChange: (checked: boolean) => void;
  size?: number;
}

/**
 * A gesture, not a `Pressable`: the tap draws the new state on the UI
 * thread as the finger lifts, and then tells JavaScript.
 */
export function Checkbox({
  asks = false,
  checked,
  color,
  disabled = false,
  className,
  hitSlop,
  inert = false,
  style,
  onCheckedChange,
  size = BORDER_RADIUS,
  ...props
}: CheckboxProps) {
  const defaultPrimary = useColor("primary");
  const primary = color ?? defaultPrimary;
  const primaryForegroundColor = useColor("primaryForeground");
  // The hairline border colour is too faint for an empty circle.
  const borderColor = useColor("textMuted");

  const shown = useSharedValue(checked);
  const pressed = useSharedValue(false);
  React.useEffect(() => {
    shown.set(checked);
  }, [checked, shown]);
  // Built once it can be needed (checked, or a finger down), so an empty
  // circle in a long list costs no view for it.
  const [hasCheck, setHasCheck] = React.useState(checked);
  if (checked && !hasCheck) {
    setHasCheck(true);
  }

  const tap = useTapGesture({
    enabled: !(disabled || inert),
    hitSlop,
    // Android goes on with the tap as a list scrolls: a flick ticked a circle.
    maxDistance: 10,
    onActivate: () => {
      "worklet";
      const next = !shown.get();
      if (!asks) {
        shown.set(next);
      }
      scheduleOnRN(onCheckedChange, next);
    },
    onBegin: () => {
      "worklet";
      pressed.set(true);
      scheduleOnRN(setHasCheck, true);
    },
    onFinalize: () => {
      "worklet";
      pressed.set(false);
    },
  });

  const pressStyle = useAnimatedStyle(() => ({
    opacity: pressed.get() ? 0.6 : 1,
  }));
  const circleStyle = useAnimatedStyle(() => ({
    backgroundColor: shown.get() ? primary : "transparent",
    borderColor: shown.get() ? primary : color ?? borderColor,
  }));
  const checkStyle = useAnimatedStyle(() => ({
    opacity: shown.get() ? 1 : 0,
  }));

  return (
    <GestureDetector gesture={tap}>
      <Animated.View
        accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled }}
        accessible
        className={cn(
          "flex-row items-center py-1",
          disabled && "opacity-50",
          className
        )}
        // The gesture's room to miss, claimed from what is under it too: on
        // Android a tap there also reached the row, which opened its page.
        hitSlop={hitSlop}
        // VoiceOver's double tap, which the gesture never sees.
        onAccessibilityTap={
          disabled ? undefined : () => onCheckedChange(!checked)
        }
        style={[style, pressStyle]}
        {...props}
      >
        <Animated.View
          style={[
            {
              alignItems: "center",
              borderRadius: size,
              borderWidth: 1.5,
              height: size,
              justifyContent: "center",
              width: size,
            },
            circleStyle,
          ]}
        >
          {hasCheck ? (
            <Animated.View style={checkStyle}>
              <Check
                color={primaryForegroundColor}
                size={Math.round(size * 0.62)}
                strokeLinecap="round"
                strokeWidth={3}
              />
            </Animated.View>
          ) : null}
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}
