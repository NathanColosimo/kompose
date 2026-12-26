import { Button, Host, Image } from "@expo/ui/swift-ui";
import {
  accessibilityHint,
  accessibilityLabel,
  buttonBorderShape,
  buttonStyle,
  frame,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColor } from "@/hooks/use-color";

/** What the open tray stands on: the tab bar, over the bottom inset. */
export const useTrayFloor = () => useSafeAreaInsets().bottom;

export function TrayRoundButton({
  isOpen,
  onPress,
  size,
  symbol,
}: {
  isOpen: boolean;
  onPress: () => void;
  size: number;
  symbol:
    | "tray"
    | "tray.and.arrow.down"
    | "tray.and.arrow.down.fill"
    | "tray.fill";
}) {
  const foreground = useColor("foreground");
  return (
    <Host matchContents>
      <Button
        modifiers={[
          buttonStyle("glass"),
          buttonBorderShape("circle"),
          tint(foreground),
          accessibilityLabel(
            isOpen ? "Hide tasks with no time" : "Tasks with no time"
          ),
          accessibilityHint("Lists the tasks still to do that have no time"),
        ]}
        onPress={onPress}
      >
        <Image
          color={foreground}
          modifiers={[frame({ height: size - 14, width: size - 14 })]}
          size={18}
          systemName={symbol}
        />
      </Button>
    </Host>
  );
}
