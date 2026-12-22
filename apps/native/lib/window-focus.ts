import { AppState } from "react-native";

// Android's menus and questions are windows of their own. iOS sends neither
// event.
let hasFocus = true;
AppState.addEventListener("blur", () => {
  hasFocus = false;
});
AppState.addEventListener("focus", () => {
  hasFocus = true;
});

/**
 * Runs it now, or once the app's window has the focus back: until then
 * Android gives a focused field no keyboard.
 */
export function whenWindowFocused(run: () => void) {
  if (hasFocus) {
    run();
    return;
  }
  const focus = AppState.addEventListener("focus", () => {
    focus.remove();
    run();
  });
}
