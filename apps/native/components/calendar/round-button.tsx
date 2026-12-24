import type { ReactNode } from "react";
import { Pressable } from "react-native";

/** A round button over the calendar on Android, which has no glass. */
export function RoundButton({
  children,
  hint,
  label,
  onPress,
  size,
}: {
  children: ReactNode;
  hint?: string;
  label: string;
  onPress: () => void;
  size: number;
}) {
  return (
    <Pressable
      accessibilityHint={hint}
      accessibilityLabel={label}
      accessibilityRole="button"
      className="border-border bg-card items-center justify-center gap-px rounded-full border shadow-lg shadow-black/20 active:opacity-80"
      onPress={onPress}
      style={{ height: size, width: size }}
    >
      {children}
    </Pressable>
  );
}
