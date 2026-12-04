import React from "react";
import { Keyboard, Pressable } from "react-native";
import Animated, {
  Easing,
  FadeInDown,
  FadeOutDown,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "@/components/ui/text";

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const ENTER = FadeInDown.duration(250).easing(EASE_OUT);
const EXIT = FadeOutDown.duration(200).easing(EASE_OUT);

/** The notice's height: its Undo button's. */
export const COMPLETED_NOTICE_HEIGHT = 48;

/** How much of the bottom of the screen the keyboard covers. */
export function useKeyboardHeight() {
  const [height, setHeight] = React.useState(
    () => Keyboard.metrics()?.height ?? 0
  );
  React.useEffect(() => {
    const shown = Keyboard.addListener("keyboardWillShow", (event) =>
      setHeight(event.endCoordinates.height)
    );
    const hidden = Keyboard.addListener("keyboardWillHide", () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

/**
 * Says what was just completed and offers to undo it, just above the tab bar,
 * or above the keyboard while the search field has it up. Each tab's safe
 * area ends at the top of the tab bar, so the bottom inset is the bar's
 * height.
 */
export function CompletedNotice({
  message,
  onUndo,
}: {
  /** "Completed “Call mom”", or "Completed 3 tasks". */
  message: string;
  onUndo: () => void;
}) {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  return (
    <Animated.View
      className="bg-foreground absolute right-4 left-4 flex-row items-center rounded-2xl pl-4 shadow-md shadow-black/20"
      entering={ENTER}
      exiting={EXIT}
      style={{
        bottom: Math.max(insets.bottom, keyboardHeight) + 8,
        transitionDuration: 250,
        transitionProperty: "bottom",
      }}
    >
      <Text className="text-background flex-1 text-[15px]" numberOfLines={1}>
        {message}
      </Text>
      <Pressable
        accessibilityRole="button"
        className="justify-center px-4 active:opacity-60"
        onPress={onUndo}
        style={{ height: COMPLETED_NOTICE_HEIGHT }}
      >
        <Text className="font-sans-medium text-background text-[15px]">
          Undo
        </Text>
      </Pressable>
    </Animated.View>
  );
}
