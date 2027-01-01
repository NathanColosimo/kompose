import type { useSourcePriorities } from "@kompose/state/hooks/use-source-priorities";
import { settingsInitials } from "@kompose/state/initials";
import type { Href } from "expo-router";
import { router } from "expo-router";
import type { LucideIcon } from "lucide-react-native";
import Check from "lucide-react-native/icons/check";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import TriangleAlert from "lucide-react-native/icons/triangle-exclamation-point";
import type { ReactNode } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useAnimatedRef } from "react-native-reanimated";
import { Icon } from "@/components/ui/icon";
import { ScrolledBar } from "@/components/ui/scrolled-bar";
import { Text } from "@/components/ui/text";

/**
 * A page pushed from the list scrolls under its bar (`ScrolledBar`); the
 * list itself (`isList`) has the tab's opaque bar.
 */
export function SettingsPage({
  children,
  isList = false,
}: {
  children: ReactNode;
  isList?: boolean;
}) {
  const scroll = useAnimatedRef<ScrollView>();
  return (
    <>
      <ScrollView
        className="bg-background flex-1"
        contentContainerClassName="gap-7 px-4 pt-3 pb-8"
        contentInsetAdjustmentBehavior="automatic"
        ref={scroll}
      >
        {children}
      </ScrollView>
      {isList ? null : <ScrolledBar scrollRef={scroll} />}
    </>
  );
}

/**
 * Large text from this scale up moves a row's value and action under its
 * title. Beside it, "Apple Health" and "Not connected" don't fit a 393pt phone.
 */
const STACKED_ROW_FONT_SCALE = 1.2;

const TITLE_TONES = {
  default: "text-foreground",
  muted: "text-muted-foreground",
};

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
  action?: ReactNode;
  detail?: string | null;
  disabled?: boolean;
  leading?: ReactNode;
  onPress?: () => void;
  selected?: boolean;
  title: string;
  tone?: keyof typeof TITLE_TONES;
  value?: string;
}) {
  const stacked = useWindowDimensions().fontScale >= STACKED_ROW_FONT_SCALE;
  const content = (
    <>
      {leading}
      <View
        className="border-border min-h-[52px] flex-1 flex-row items-center gap-2 self-stretch py-2.5 pr-4"
        // Above the text, as a FormItem draws its own.
        style={{ borderTopWidth: StyleSheet.hairlineWidth }}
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

export function SourceStatus({
  query,
}: {
  query: ReturnType<typeof useSourcePriorities>;
}) {
  if (query.isPending) {
    return <SettingsRow title="Loading sources…" tone="muted" />;
  }
  return query.isError ? (
    <SettingsRow
      onPress={() => {
        void query.refetch();
      }}
      title="Couldn't load sources. Tap to retry."
    />
  ) : null;
}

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
  leading?: ReactNode;
  title: string;
  value?: string;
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

export function RowAction({
  accessibilityLabel,
  disabled,
  label,
  onPress,
}: {
  accessibilityLabel: string;
  disabled: boolean;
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

export function Avatar({
  icon,
  image,
  name,
  size = 36,
}: {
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
          {settingsInitials(name) || "?"}
        </Text>
      )}
    </View>
  );
}
