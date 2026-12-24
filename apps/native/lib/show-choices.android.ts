import { Alert } from "./alert";
import type * as Ios from "./show-choices";

export const showChoices: typeof Ios.showChoices = (
  { cancelButtonIndex, disabledButtonIndices, message, options, title },
  onPick
) =>
  Alert.alert(
    title ?? "",
    message,
    options.map((text, index) => ({
      disabled: disabledButtonIndices?.includes(index),
      onPress: () => onPick(index),
      style: index === cancelButtonIndex ? "cancel" : "default",
      text,
    }))
  );
