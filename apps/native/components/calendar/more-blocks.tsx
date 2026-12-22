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
import { View } from "react-native";
import { Text } from "@/components/ui/text";
import {
  MAX_CALENDAR_TEXT_SCALE,
  useCalendarTextScale,
  useTaskMarkColor,
} from "./calendar-blocks";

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

/** At the default text size. */
const BADGE_PT = 16;
/** So much of the last bar to start shows above the count. */
const BAR_ABOVE_BADGE_PT = 8;
/** The menu takes touches this far past the bars and the count. */
const SLOP_PT = 8;

/**
 * The menu of items with no room for a block, over the bars that stand for
 * them (`left` to `right`), with their count.
 */
export function MoreBlocks({
  bars,
  children,
  heading,
  label,
  left,
  right,
  zIndex,
}: {
  /** In start order, in points from midnight. */
  bars: { bottom: number; top: number }[];
  children: ReactNode;
  heading: string;
  label: string;
  left: number;
  right: number;
  zIndex: number;
}) {
  const badge = BADGE_PT * useCalendarTextScale();
  // Just under the last to start, but not past the foot of the longest: a
  // block right after them has its title there.
  const last = bars.at(-1) ?? { bottom: 0, top: 0 };
  const foot = Math.max(...bars.map((bar) => bar.bottom));
  const badgeTop = Math.max(
    Math.min(last.bottom, foot - badge),
    last.top + BAR_ABOVE_BADGE_PT
  );
  const top = Math.min(...bars.map((bar) => bar.top)) - SLOP_PT;
  const bottom = Math.max(badgeTop + badge, foot) + SLOP_PT;
  return (
    <MoreMenu
      badge={
        // Wide enough for its number where the bars are not.
        <View
          className="absolute right-px items-end"
          style={{ height: badge, top: badgeTop - top, width: 2 * badge }}
        >
          <View
            className="bg-background h-full rounded-md p-px"
            style={{ minWidth: badge }}
          >
            <View className="bg-foreground h-full items-center justify-center rounded-[5px] px-[3px]">
              <Text
                className="font-sans-medium text-background text-[11px] leading-[13px]"
                maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
                numberOfLines={1}
              >
                +{bars.length}
              </Text>
            </View>
          </View>
        </View>
      }
      heading={heading}
      hint="Lists everything at this time"
      label={label}
      style={{
        height: bottom - top,
        left: left - SLOP_PT,
        top,
        width: right - left + SLOP_PT,
        zIndex,
      }}
    >
      {children}
    </MoreMenu>
  );
}
