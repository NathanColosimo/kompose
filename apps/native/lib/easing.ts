import { cubicBezier, Easing } from "react-native-reanimated";

export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

export const EASE_OUT_CSS = cubicBezier(0.23, 1, 0.32, 1);

/** The composer and Undo notice follow a downward swipe and resist a pull up. */
export function resistedDragY(translationY: number) {
  "worklet";
  return translationY > 0 ? translationY : -Math.sqrt(-translationY);
}
