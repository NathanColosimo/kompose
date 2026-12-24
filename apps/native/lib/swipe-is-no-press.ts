import { PanResponder } from "react-native";

/**
 * Spread on a view around rows: a finger that moves sideways presses none of
 * them. React Native ends a press only once the finger is off what it
 * pressed, and a row is as wide as the screen.
 */
export const { panHandlers: SWIPE_IS_NO_PRESS } = PanResponder.create({
  // A finger that shakes a little as it taps still presses.
  onMoveShouldSetPanResponderCapture: (_, { dx }) => Math.abs(dx) > 10,
  // Android's lists can still scroll in the same touch.
  onShouldBlockNativeResponder: () => false,
});
