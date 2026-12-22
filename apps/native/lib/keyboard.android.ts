import { Dimensions, useWindowDimensions } from "react-native";
import { usePaneSize } from "@/lib/layout";
import type * as Ios from "./keyboard";

/** Android tells React Native only once the keyboard has moved. */
export const KEYBOARD_SHOWS = "keyboardDidShow";
export const KEYBOARD_HIDES = "keyboardDidHide";

/** The `height` React Native gives stops at the navigation bar. */
export const keyboardHeight: typeof Ios.keyboardHeight = ({ screenY }) =>
  Dimensions.get("window").height - screenY;

/** A tab's screen ends at the top of the tab bar, which the keyboard covers. */
export const useKeyboardBelow: typeof Ios.useKeyboardBelow = () =>
  useWindowDimensions().height - usePaneSize().height;
