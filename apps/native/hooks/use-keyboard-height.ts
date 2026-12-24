import { useEffect, useState } from "react";
import { Keyboard } from "react-native";
import {
  KEYBOARD_HIDES,
  KEYBOARD_SHOWS,
  keyboardHeight,
  useKeyboardBelow,
} from "@/lib/keyboard";

/**
 * How far up this screen the keyboard is. With `isLeaving`, the keyboard up
 * now is on its way down and counts as gone.
 */
export function useKeyboardHeight(isLeaving = false) {
  const below = useKeyboardBelow();
  const [height, setHeight] = useState(() => {
    const shown = isLeaving ? undefined : Keyboard.metrics();
    return shown ? keyboardHeight(shown) : 0;
  });
  useEffect(() => {
    const shown = Keyboard.addListener(KEYBOARD_SHOWS, (event) =>
      setHeight(keyboardHeight(event.endCoordinates))
    );
    const hidden = Keyboard.addListener(KEYBOARD_HIDES, () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return Math.max(height - below, 0);
}
