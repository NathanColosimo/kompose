import { ArchiveRestore, Inbox } from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import { RoundButton } from "./round-button";
import { useBesideTabBar } from "./today-button";
import type * as Ios from "./tray-round-button";

/** The button isn't beside the tab bar here but over it, under the open tray. */
export const useTrayFloor: typeof Ios.useTrayFloor = () => {
  const { bottom, size } = useBesideTabBar();
  return bottom + size;
};

const LOOKS = {
  tray: { icon: Inbox, strokeWidth: 2 },
  "tray.and.arrow.down": { icon: ArchiveRestore, strokeWidth: 2 },
  "tray.and.arrow.down.fill": { icon: ArchiveRestore, strokeWidth: 2.5 },
  "tray.fill": { icon: Inbox, strokeWidth: 2.5 },
} as const;

export const TrayRoundButton: typeof Ios.TrayRoundButton = ({
  isOpen,
  onPress,
  size,
  symbol,
}) => {
  const { icon, strokeWidth } = LOOKS[symbol];
  return (
    <RoundButton
      hint="Lists the tasks still to do that have no time"
      label={isOpen ? "Hide tasks with no time" : "Tasks with no time"}
      onPress={onPress}
      size={size}
    >
      <Icon as={icon} size={20} strokeWidth={strokeWidth} />
    </RoundButton>
  );
};
