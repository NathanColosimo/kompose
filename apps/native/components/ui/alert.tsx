import type { LucideIcon } from "lucide-react-native";
import type React from "react";
import { View } from "react-native";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { BORDER_RADIUS } from "@/theme/globals";

interface AlertContent {
  children: React.ReactNode;
}

export function Alert({ children, icon }: AlertContent & { icon: LucideIcon }) {
  const destructive = useColor("destructive");
  const backgroundColor = useColor("card");

  return (
    <View
      style={{
        position: "relative",
        padding: BORDER_RADIUS,
        borderRadius: BORDER_RADIUS,
        backgroundColor,
        borderWidth: 1,
        borderColor: destructive,
      }}
    >
      <View
        style={{
          position: "absolute",
          top: BORDER_RADIUS,
          left: BORDER_RADIUS,
        }}
      >
        <Icon as={icon} color={destructive} size={16} />
      </View>
      {children}
    </View>
  );
}

export function AlertTitle({ children }: AlertContent) {
  return (
    <Text style={{ paddingLeft: 24 }} variant="title">
      {children}
    </Text>
  );
}

export function AlertDescription({ children }: AlertContent) {
  return (
    <Text style={{ marginTop: 8, paddingLeft: 24 }} variant="caption">
      {children}
    </Text>
  );
}
