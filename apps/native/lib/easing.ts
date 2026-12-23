import { cubicBezier, Easing } from "react-native-reanimated";

export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

export const EASE_OUT_CSS = cubicBezier(0.23, 1, 0.32, 1);

/**
 * The sidebar's and the inspector's slides, which start from rest beside
 * what stays. `SlideViewModule.swift` has the same curve.
 */
export const EASE_IN_OUT = Easing.bezier(0.4, 0, 0.2, 1);
