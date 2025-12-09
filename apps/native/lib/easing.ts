import { cubicBezier, Easing } from "react-native-reanimated";

/** The app's ease-out: quick to start, slow to settle. For `withTiming`. */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/** The same ease-out for CSS transitions and animations. */
export const EASE_OUT_CSS = cubicBezier(0.23, 1, 0.32, 1);
