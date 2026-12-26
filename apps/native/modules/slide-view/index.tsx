import { requireNativeView } from "expo";
import type { ViewProps } from "react-native";
import { withUniwind } from "uniwind";

/**
 * A view that slides to a new `transform` in `slideMs`, or is there at once
 * for 0. See `ios/SlideViewModule.swift`.
 */
export const SlideView = withUniwind(
  requireNativeView<ViewProps & { slideMs: number }>("SlideView")
);
