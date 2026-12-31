import type { ReactNode } from "react";
import type { ViewStyle } from "react-native";
import { Pressable } from "react-native";

/** Android has no glass: a button over the calendar is a small card there. */
export function RoundButton({
  children,
  label,
  onPress,
  size,
  style,
}: {
  children: ReactNode;
  label: string;
  onPress: () => void;
  size: number;
  style: Pick<ViewStyle, "bottom" | "left" | "right">;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      className="border-border bg-card absolute items-center justify-center rounded-full border px-3.5 shadow-lg shadow-black/20 active:opacity-80"
      onPress={onPress}
      style={{ height: size, minWidth: size, ...style }}
    >
      {children}
    </Pressable>
  );
}
