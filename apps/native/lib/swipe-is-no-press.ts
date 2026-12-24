import { PanResponder } from "react-native";

const SWIPE_PT = 10;

/**
 * Spread on a view around rows: a finger that moves sideways presses none of
 * them. React Native ends a press only once the finger is off what it
 * pressed, and a row is as wide as the screen.
 */
export const { panHandlers: SWIPE_IS_NO_PRESS } = PanResponder.create({
  onMoveShouldSetPanResponderCapture: (_, { dx }) => Math.abs(dx) > SWIPE_PT,
  // Android's lists can still scroll in the same touch.
  onShouldBlockNativeResponder: () => false,
});
