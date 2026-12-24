/**
 * What a scroll view gives up at its bottom to the keyboard. Nothing on iOS,
 * which insets it (`automaticallyAdjustKeyboardInsets`).
 */
export function useKeyboardRoom() {
  return 0;
}
