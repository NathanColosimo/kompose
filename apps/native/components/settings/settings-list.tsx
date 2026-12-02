import type { Href } from "expo-router";
import { router } from "expo-router";
import type { LucideIcon } from "lucide-react-native";
import { Check, ChevronRight, TriangleAlert } from "lucide-react-native";
import type { ReactNode } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";

/** One Settings page: its groups, clear of the header and the tab bar. */
export function SettingsPage({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      className="bg-background flex-1"
      contentContainerClassName="gap-7 px-4 pt-3 pb-8"
      contentInsetAdjustmentBehavior="automatic"
    >
      {children}
    </ScrollView>
  );
}

/** A card of rows, with an optional heading above and a note below. */
export function SettingsGroup({
  children,
  footer,
  title,
}: {
  children: ReactNode;
  footer?: string;
  title?: string;
}) {
  return (
    <View className="gap-2">
      {title ? (
        <Text
          accessibilityRole="header"
          className="font-sans-medium text-muted-foreground px-4 text-[13px]"
        >
          {title}
        </Text>
      ) : null}
      <View
        className="border-border bg-card overflow-hidden rounded-[20px]"
        style={{
          borderCurve: "continuous",
          borderWidth: StyleSheet.hairlineWidth,
        }}
      >
        {/* Every row draws a hairline under its text; this pulls the last
            row's out of the card, where it is clipped. */}
        <View style={{ marginBottom: -StyleSheet.hairlineWidth }}>
          {children}
        </View>
      </View>
      {footer ? (
        <Text className="text-muted-foreground px-4 text-[13px] leading-snug">
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Large text from this scale up moves a row's value and action under its
 * title. Beside it, "Apple Health" and "Not connected" no longer fit a
 * 393pt phone, and an email next to Unlink breaks mid-address.
 */
const STACKED_ROW_FONT_SCALE = 1.2;

const TITLE_TONES = {
  default: "text-foreground",
  destructive: "text-destructive",
  muted: "text-muted-foreground",
};

/** One line of a group. It is a button when it has `onPress`. */
export function SettingsRow({
  accessory,
  action,
  detail,
  disabled = false,
  leading,
  onPress,
  selected,
  title,
  tone = "default",
  value,
}: {
  /** Kept at the row's right edge at any text size, such as a chevron. */
  accessory?: ReactNode;
  /** RowActions, on the right (or under the title, at large text). */
  action?: ReactNode;
  /** A second line under the title. */
  detail?: string | null;
  disabled?: boolean;
  /** An icon or avatar before the title. */
  leading?: ReactNode;
  onPress?: () => void;
  /** Whether this is the chosen option of its group, shown as a checkmark. */
  selected?: boolean;
  title: string;
  tone?: keyof typeof TITLE_TONES;
  /** The setting's current value, on the right (or under the title). */
  value?: string;
}) {
  const stacked = useWindowDimensions().fontScale >= STACKED_ROW_FONT_SCALE;
  const content = (
    <>
      {leading}
      <View
        className="border-border min-h-[52px] flex-1 flex-row items-center gap-2 self-stretch py-2.5 pr-4"
        style={{ borderBottomWidth: StyleSheet.hairlineWidth }}
      >
        {/* Names and emails wrap rather than truncate: two similar accounts
            must stay tellable apart beside Unlink, at any text size. */}
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className={`text-[17px] ${TITLE_TONES[tone]}`}>{title}</Text>
          {detail ? (
            <Text className="text-muted-foreground text-[15px]">{detail}</Text>
          ) : null}
          {stacked && value ? (
            <Text className="text-muted-foreground text-[15px]">{value}</Text>
          ) : null}
          {stacked && action ? (
            // Pulled left by the action's own padding, so its label lines up
            // with the text above.
            <View className="mt-1 -ml-2.5 self-start">{action}</View>
          ) : null}
        </View>
        {stacked || !value ? null : (
          <Text className="text-muted-foreground max-w-[60%] text-right text-[15px]">
            {value}
          </Text>
        )}
        {stacked ? null : action}
        {selected ? <Icon as={Check} size={20} strokeWidth={2.5} /> : null}
        {accessory}
      </View>
    </>
  );
  const className = `flex-row items-center gap-3 pl-4 ${disabled ? "opacity-50" : ""}`;

  if (!onPress) {
    return <View className={className}>{content}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      className={`active:bg-muted/50 ${className}`}
      disabled={disabled}
      onPress={onPress}
    >
      {content}
    </Pressable>
  );
}

/** A row that opens another Settings page. */
export function SettingsLink({
  detail,
  href,
  leading,
  title,
  value,
  warning = false,
}: {
  detail?: string;
  href: Href;
  leading: ReactNode;
  title: string;
  value?: string;
  /** Marks the row as needing the user, beside its value. */
  warning?: boolean;
}) {
  return (
    <SettingsRow
      accessory={
        <>
          {warning ? (
            <Icon as={TriangleAlert} className="text-destructive" size={18} />
          ) : null}
          <Icon
            as={ChevronRight}
            className="text-muted-foreground/60"
            size={20}
          />
        </>
      }
      detail={detail}
      leading={leading}
      onPress={() => router.push(href)}
      title={title}
      value={value}
    />
  );
}

/** A quiet text action for a row, such as Unlink or Remove. */
export function RowAction({
  accessibilityLabel,
  disabled = false,
  label,
  onPress,
}: {
  accessibilityLabel: string;
  disabled?: boolean;
  label: string;
  onPress: () => void;
}) {
  const stacked = useWindowDimensions().fontScale >= STACKED_ROW_FONT_SCALE;
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      // Inline, a fixed width keeps "Unlink" and "Unlinking…" the same size;
      // stacked under the title, the label starts where the text does.
      className={`active:bg-muted rounded-md px-2.5 py-1.5 ${stacked ? "items-start" : "min-w-24 items-end"} ${disabled ? "opacity-50" : ""}`}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
    >
      <Text className="text-foreground text-[15px]">{label}</Text>
    </Pressable>
  );
}

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/** A person's or app's picture, or else an icon or their initials. */
export function Avatar({
  icon,
  image,
  name,
  size = 36,
}: {
  /** Drawn when there is no image, in place of initials. */
  icon?: LucideIcon;
  image?: string | null;
  name: string;
  size?: number;
}) {
  const circle = { borderRadius: size / 2, height: size, width: size };
  if (image) {
    return <Image source={{ uri: image }} style={circle} />;
  }
  return (
    // Decorative (the name is beside it) and a fixed size: the icon or
    // initials don't grow with the text, and VoiceOver skips them.
    <View
      accessibilityElementsHidden
      className="bg-muted items-center justify-center"
      importantForAccessibility="no-hide-descendants"
      style={circle}
    >
      {icon ? (
        <Icon as={icon} className="text-muted-foreground" size={size / 2} />
      ) : (
        <Text
          className="font-sans-medium text-muted-foreground"
          maxFontSizeMultiplier={1}
          style={{ fontSize: size * 0.36 }}
        >
          {initials(name) || "?"}
        </Text>
      )}
    </View>
  );
}
