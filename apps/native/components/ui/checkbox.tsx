import { Check } from "lucide-react-native";
import {
  Pressable,
  type PressableProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { Text } from "@/components/ui/text";
import { View } from "@/components/ui/view";
import { useColor } from "@/hooks/use-color";
import { cn } from "@/lib/utils";
import { BORDER_RADIUS } from "@/theme/globals";

interface CheckboxProps extends Omit<PressableProps, "onPress" | "children"> {
  checked: boolean;
  label?: string;
  error?: string;
  disabled?: boolean;
  className?: string;
  style?: ViewStyle;
  labelStyle?: TextStyle;
  onCheckedChange: (checked: boolean) => void;
  /** The circle's width and height. A task's own is 26pt. */
  size?: number;
}

export function Checkbox({
  checked,
  error,
  disabled = false,
  label,
  className,
  style,
  labelStyle,
  onCheckedChange,
  size = BORDER_RADIUS,
  ...props
}: CheckboxProps) {
  const primary = useColor("primary");
  const primaryForegroundColor = useColor("primaryForeground");
  const danger = useColor("red");
  // An empty circle has to read as a control, so it takes the muted text
  // colour: the hairline border colour is too faint.
  const borderColor = useColor("textMuted");

  return (
    // A Pressable, which is dimmed only while it is held. A
    // TouchableOpacity fades back over 250 ms after the touch, so the check
    // a tap had just drawn was faint at first.
    <Pressable
      className={cn(
        "flex-row items-center py-1 active:opacity-60",
        disabled && "opacity-50",
        className
      )}
      disabled={disabled}
      onPress={() => onCheckedChange(!checked)}
      style={style}
      {...props}
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size,
          borderWidth: 1.5,
          borderColor: checked ? primary : borderColor,
          backgroundColor: checked ? primary : "transparent",
          alignItems: "center",
          justifyContent: "center",
          marginRight: label ? 8 : 0,
        }}
      >
        {checked && (
          <Check
            color={primaryForegroundColor}
            size={Math.round(size * 0.62)}
            strokeLinecap="round"
            strokeWidth={3}
          />
        )}
      </View>
      {label && (
        <Text
          ellipsizeMode="tail"
          numberOfLines={1}
          pointerEvents="none"
          style={[
            {
              color: error ? danger : primary,
            },
            labelStyle,
          ]}
          variant="caption"
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}
