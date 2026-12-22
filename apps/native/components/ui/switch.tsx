import type { SwitchProps } from "react-native";
import { Switch as NativeSwitch } from "react-native";
import { useColor } from "@/hooks/use-color";

export function Switch({
  value,
  ...props
}: Pick<SwitchProps, "accessibilityLabel" | "onValueChange" | "value">) {
  const textColor = useColor("text");
  const backgroundColor = useColor("background");
  return (
    <NativeSwitch
      thumbColor={value ? backgroundColor : undefined}
      trackColor={{ true: textColor }}
      value={value}
      {...props}
    />
  );
}
