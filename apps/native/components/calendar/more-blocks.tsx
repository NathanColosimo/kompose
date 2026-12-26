import type { Task } from "@kompose/api/routers/task/contract";
import type { ReactNode } from "react";
import { View } from "react-native";
import { Text } from "@/components/ui/text";
import { MORE_BADGE_PT } from "./block-fit";
import { MAX_CALENDAR_TEXT_SCALE, useTaskMarkColor } from "./calendar-blocks";
import { MoreMenu, MoreRow } from "./more-menu";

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
