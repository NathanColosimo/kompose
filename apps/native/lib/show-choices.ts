import type { ActionSheetIOSOptions } from "react-native";
import { ActionSheetIOS } from "react-native";

/** `onPick` gets the index of the option chosen. */
export function showChoices(
  options: ActionSheetIOSOptions,
  onPick: (index: number) => void
) {
  ActionSheetIOS.showActionSheetWithOptions(options, onPick);
}
