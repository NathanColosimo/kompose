import type { KeyboardMetrics } from "react-native";

/** iOS says where the keyboard is going as it starts to move. */
export const KEYBOARD_SHOWS = "keyboardWillShow";
export const KEYBOARD_HIDES = "keyboardWillHide";

/** From the bottom of the window up. */
export const keyboardHeight = ({ height }: KeyboardMetrics) => height;

/** How much of that height is below the bottom of this screen. */
export function useKeyboardBelow() {
  return 0;
}

/** iOS blurs a field when its keyboard is put away. */
export function useBlurWithKeyboard(_isFocused: boolean) {
  // Nothing to do.
}
