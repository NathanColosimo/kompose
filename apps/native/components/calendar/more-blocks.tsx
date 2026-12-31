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
import type { Task } from "@kompose/api/routers/task/contract";
import type { ReactNode } from "react";
import { createContext, use, useCallback, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/ui/text";
import { MORE_BADGE_PT } from "./block-fit";
import { MAX_CALENDAR_TEXT_SCALE, useTaskMarkColor } from "./calendar-blocks";

export function MoreTaskRow({
  onPress,
  task,
  time = "No time set",
}: {
  onPress: () => void;
  task: Task;
  time?: string;
}) {
  const done = task.status === "done";
  return (
    <MoreRow
      color={useTaskMarkColor(task)}
      onPress={onPress}
      systemImage={done ? "checkmark.square.fill" : "square"}
      time={`${done ? "Done" : "Task"} · ${time}`}
      title={task.title}
    />
  );
}

/** Closes Android's menu, a card of ours. */
const CloseMenuContext = createContext<() => void>(() => undefined);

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
  const closeMenu = use(CloseMenuContext);
  if (Platform.OS === "android") {
    return (
      <Pressable
        accessibilityRole="button"
        className="min-h-12 flex-row items-center gap-3 px-5 py-2 active:opacity-60"
        onPress={() => {
          closeMenu();
          onPress();
        }}
      >
        <View
          className="bg-muted-foreground size-3 rounded-full"
          style={color ? { backgroundColor: color } : undefined}
        />
        <View className="shrink">
          <Text numberOfLines={1}>{title}</Text>
          <Text className="text-muted-foreground text-[13px]">{time}</Text>
        </View>
      </Pressable>
    );
  }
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
  const [isOpen, setIsOpen] = useState(false);
  const close = useCallback(() => setIsOpen(false), []);
  if (Platform.OS === "android") {
    return (
      <>
        <Pressable
          accessibilityHint={hint}
          accessibilityLabel={label}
          accessibilityRole="button"
          onPress={() => setIsOpen(true)}
          style={{ ...style, position: "absolute" }}
        >
          {badge}
        </Pressable>
        <Modal
          animationType="fade"
          navigationBarTranslucent
          onRequestClose={close}
          statusBarTranslucent
          transparent
          visible={isOpen}
        >
          <Pressable
            accessible={false}
            className="flex-1 justify-center bg-black/40 px-10 py-20"
            onPress={close}
          >
            <View className="bg-card shrink rounded-3xl py-3">
              <Text className="text-muted-foreground px-5 py-2 text-[13px]">
                {heading}
              </Text>
              <ScrollView className="grow-0">
                <CloseMenuContext value={close}>{children}</CloseMenuContext>
              </ScrollView>
            </View>
          </Pressable>
        </Modal>
      </>
    );
  }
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

/** A badge takes touches this far past its left, top and bottom edges. */
const BADGE_SLOP_PT = { left: 16, vertical: 8 };

export function MoreBlocks({
  children,
  count,
  heading,
  label,
  left,
  top,
  zIndex,
}: {
  children: ReactNode;
  count: number;
  heading: string;
  label: string;
  left: number;
  top: number;
  zIndex: number;
}) {
  return (
    <MoreMenu
      badge={
        <View
          className="bg-background rounded-md p-px"
          style={{
            ...MORE_BADGE_PT,
            marginLeft: BADGE_SLOP_PT.left,
            marginTop: BADGE_SLOP_PT.vertical,
          }}
        >
          <View className="h-full items-center justify-center rounded-[5px] bg-red-700">
            <Text
              className="font-sans-medium text-[11px] leading-[13px] text-white"
              maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
              numberOfLines={1}
            >
              +{count}
            </Text>
          </View>
        </View>
      }
      heading={heading}
      hint="Lists them and the one they are hidden behind"
      label={label}
      // 20 by 16pt: the slop makes it a 36 by 32pt target.
      style={{
        height: MORE_BADGE_PT.height + 2 * BADGE_SLOP_PT.vertical,
        left: left - BADGE_SLOP_PT.left,
        top: top - BADGE_SLOP_PT.vertical,
        width: MORE_BADGE_PT.width + BADGE_SLOP_PT.left,
        zIndex,
      }}
    >
      {children}
    </MoreMenu>
  );
}
