import { Check } from "lucide-react-native";
import type { TextStyle } from "react-native";
import { Touchable, type TouchableProps } from "react-native-gesture-handler";
import { Text } from "@/components/ui/text";
import { View } from "@/components/ui/view";
import { useColor } from "@/hooks/use-color";
import { BORDER_RADIUS } from "@/theme/globals";

interface CheckboxProps
  extends Omit<TouchableProps, "onPress" | "children" | "activeOpacity"> {
  checked: boolean;
  label?: string;
  error?: string;
  disabled?: boolean;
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
    // Dimmed by UIKit the moment a finger lands, as a tab is, not a few
    // frames later by a render (a done mark lagged a tab switch by 103 to
    // 156 ms). It brightens again quickly: a TouchableOpacity's 250 ms
    // left the check a tap had just drawn faint at first.
    <Touchable
      accessible
      activeOpacity={0.6}
      animationDuration={{ in: 0, out: 80 }}
      // The button sets its own opacity, so a disabled one is dimmed here.
      defaultOpacity={disabled ? 0.5 : 1}
      disabled={disabled}
      onPress={() => onCheckedChange(!checked)}
      style={[
        { alignItems: "center", flexDirection: "row", paddingVertical: 4 },
        style,
      ]}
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
    </Touchable>
  );
}
