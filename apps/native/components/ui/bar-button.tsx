import type { LucideIcon } from "lucide-react-native";
import { Pressable } from "react-native";
import { Icon } from "@/components/ui/icon";

/**
 * A button of Android's top bar for a `Stack.Toolbar.View`, drawn together
 * with the bar's title. The router's own buttons are Compose's, which come up
 * to 280 ms after it.
 */
export function BarButton({
  disabled = false,
  icon,
  label,
  onPress,
}: {
  disabled?: boolean;
  icon: LucideIcon;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      className="size-12 items-center justify-center active:opacity-60 disabled:opacity-40"
      disabled={disabled}
      onPress={onPress}
    >
      <Icon as={icon} size={22} />
    </Pressable>
  );
}
