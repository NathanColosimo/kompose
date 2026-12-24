import { cubicBezier, Easing } from "react-native-reanimated";

export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

export const EASE_OUT_CSS = cubicBezier(0.23, 1, 0.32, 1);
