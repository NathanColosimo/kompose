import { Switch as NativeSwitch } from "react-native";
import { useColor } from "@/hooks/use-color";
import type * as Ios from "./switch";

/**
 * Android's knob is larger than its track, so it is seen on the card. It
 * draws a colour left out in its own: teal, or the theme the app started in.
 */
export const Switch: typeof Ios.Switch = ({ value, ...props }) => {
  const textColor = useColor("text");
  const mutedColor = useColor("textMuted");
  const trackColor = useColor("input");
  return (
    <NativeSwitch
      thumbColor={value ? textColor : mutedColor}
      trackColor={{ false: trackColor, true: mutedColor }}
      value={value}
      {...props}
    />
  );
};
