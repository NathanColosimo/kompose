import {
  Button,
  Host,
  Label,
  Menu,
  Text as MenuText,
  RNHostView,
  Section,
} from "@expo/ui/swift-ui";
import {
  accessibilityHint,
  accessibilityLabel,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { View } from "react-native";

export function MoreRow({
  color,
  systemImage = "circle.fill",
  onPress,
  time,
  title,
}: {
  color: string | undefined;
  systemImage?: "circle.fill" | "square" | "checkmark.square.fill";
  onPress: () => void;
  time: string;
  title: string;
}) {
  return (
    <Button modifiers={color ? [tint(color)] : undefined} onPress={onPress}>
      <Label systemImage={systemImage} title={title} />
      <MenuText>{time}</MenuText>
    </Button>
  );
}

export function MoreMenu({
  badge,
  children,
  heading,
  hint,
  label,
  style,
}: {
  badge: ReactNode;
  /** A `MoreRow` each. */
  children: ReactNode;
  heading: string;
  hint: string;
  /** What VoiceOver reads: "3 more events, 9 – 11 AM". */
  label: string;
  style: {
    height: number;
    left: number;
    top: number;
    width: number;
    zIndex?: number;
  };
}) {
  return (
    <View
      // The menu opens itself. This takes the touch, so the day under it
      // doesn't offer a new event there as well.
      onStartShouldSetResponder={() => true}
      style={{ ...style, position: "absolute" }}
    >
      <Host ignoreSafeArea="all" style={{ flex: 1 }}>
        <Menu
          label={
            <RNHostView boundedByHost matchContents>
              <View
                accessibilityElementsHidden
                style={{ height: style.height, width: style.width }}
              >
                {badge}
              </View>
            </RNHostView>
          }
          // VoiceOver reads the menu's own button, and a double tap opens it.
          modifiers={[accessibilityLabel(label), accessibilityHint(hint)]}
        >
          <Section title={heading}>{children}</Section>
        </Menu>
      </Host>
    </View>
  );
}
