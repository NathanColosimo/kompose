import { AppState } from "react-native";

// Android's menus and questions are windows of their own. iOS sends neither
// event.
let hasFocus = true;
let keyboardFreeAt = 0;
AppState.addEventListener("blur", () => {
  hasFocus = false;
});
AppState.addEventListener("focus", () => {
  hasFocus = true;
  // Android also hides the keyboard of a window that gets the focus back,
  // about 0.1 s after this event.
  keyboardFreeAt = Date.now() + 200;
});

/** Runs it now, or once the app's window has the focus back. */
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

/** Runs it now, or once a field that takes the focus also gets the keyboard. */
export function whenKeyboardFree(run: () => void) {
  whenWindowFocused(() => {
    const wait = keyboardFreeAt - Date.now();
    if (wait > 0) {
      setTimeout(run, wait);
    } else {
      run();
    }
  });
}
