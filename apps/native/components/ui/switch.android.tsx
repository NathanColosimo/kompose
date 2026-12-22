import { Switch as NativeSwitch } from "react-native";
import { useColor } from "@/hooks/use-color";
import type * as Ios from "./switch";

/** Android's knob is larger than its track, so it is seen on the card. */
export const Switch: typeof Ios.Switch = ({ value, ...props }) => {
  const textColor = useColor("text");
  const mutedColor = useColor("textMuted");
  return (
    <NativeSwitch
      thumbColor={value ? textColor : undefined}
      trackColor={{ true: mutedColor }}
      value={value}
      {...props}
    />
  );
};
