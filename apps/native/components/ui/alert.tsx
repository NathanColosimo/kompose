import type { LucideIcon } from "lucide-react-native";
import type React from "react";
import type { TextStyle, ViewStyle } from "react-native";
import { View } from "react-native";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { BORDER_RADIUS } from "@/theme/globals";

type AlertVariant = "default" | "destructive";

interface AlertProps {
  children: React.ReactNode;
  icon?: LucideIcon;
  style?: ViewStyle;
  variant?: AlertVariant;
}

export function Alert({
  children,
  variant = "default",
  icon,
  style,
}: AlertProps) {
  const borderColor = useColor("border");
  const destructiveColor = useColor("destructive");
  const backgroundColor = useColor("card");
  const foregroundColor = useColor("foreground");

  return (
    <View
      style={[
        {
          position: "relative",
          padding: BORDER_RADIUS,
          borderRadius: BORDER_RADIUS,
          backgroundColor,
          borderWidth: 1,
          borderColor:
            variant === "destructive" ? destructiveColor : borderColor,
        },
        style,
      ]}
    >
      {icon ? (
        <View
          style={{
            position: "absolute",
            top: BORDER_RADIUS,
            left: BORDER_RADIUS,
          }}
        >
          <Icon
            as={icon}
            color={
              variant === "destructive" ? destructiveColor : foregroundColor
            }
            size={16}
          />
        </View>
      ) : null}
      {children}
    </View>
  );
}

interface AlertTitleProps {
  children: React.ReactNode;
  style?: TextStyle;
}

export function AlertTitle({ children, style }: AlertTitleProps) {
  return (
    <Text style={[{ paddingLeft: 24 }, style]} variant="title">
      {children}
    </Text>
  );
}

interface AlertDescriptionProps {
  children: React.ReactNode;
  style?: TextStyle;
}

export function AlertDescription({ children, style }: AlertDescriptionProps) {
  return (
    <Text
      style={[
        {
          marginTop: 8,
          paddingLeft: 24,
        },
        style,
      ]}
      variant="caption"
    >
      {children}
    </Text>
  );
}
