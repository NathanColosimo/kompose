import type { RecurrenceScopeOption } from "@kompose/state/recurrence-scope-options";
import { Alert } from "react-native";

/**
 * Asks which occurrences of a repeating task or event an action applies to.
 * A native alert, so it shows over a sheet and takes no state of its own;
 * Cancel calls nothing.
 */
export function askScope<TScope extends string>({
  destructive = false,
  message,
  onPick,
  options,
  title,
}: {
  destructive?: boolean;
  message: string;
  onPick: (scope: TScope) => void;
  options: readonly RecurrenceScopeOption<TScope>[];
  title: string;
}) {
  Alert.alert(title, message, [
    ...options.map((option) => ({
      onPress: () => onPick(option.value),
      style: destructive ? ("destructive" as const) : ("default" as const),
      text: option.label,
    })),
    { style: "cancel", text: "Cancel" },
  ]);
}
