import { Dimensions, Keyboard, useWindowDimensions } from "react-native";
import {
  KeyboardState,
  useAnimatedKeyboard,
  useAnimatedReaction,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { usePaneSize } from "@/lib/layout";
import type * as Ios from "./keyboard";

/** Android tells React Native only once the keyboard has moved. */
export const KEYBOARD_SHOWS = "keyboardDidShow";
export const KEYBOARD_HIDES = "keyboardDidHide";

/**
 * The `height` React Native gives stops at the navigation bar. `screenY` is
 * on the screen, where the lower app of a split screen starts further down;
 * Android moves that app clear of the bar, so there `height` is right.
 */
export const keyboardHeight: typeof Ios.keyboardHeight = ({
  height,
  screenY,
}) => Math.max(height, Dimensions.get("window").height - screenY);

/** A tab's screen ends at the top of the tab bar, which the keyboard covers. */
export const useKeyboardBelow: typeof Ios.useKeyboardBelow = () =>
  useWindowDimensions().height - usePaneSize().height;

const blurField = () => Keyboard.dismiss();

/**
 * Back hides the keyboard and leaves its field focused. Read from the
 * animation: React Native's event waits for the next layout, and none comes
 * while a question is open.
 */
export const useBlurWithKeyboard: typeof Ios.useBlurWithKeyboard = (
  isFocused
) => {
  const { state } = useAnimatedKeyboard();
  useAnimatedReaction(
    () => state.get() === KeyboardState.CLOSED,
    (isClosed, wasClosed) => {
      if (isFocused && isClosed && wasClosed === false) {
        scheduleOnRN(blurField);
      }
    }
  );
};
