import { CalendarPlus, CircleCheck } from "lucide-react-native";
import { Pressable, useWindowDimensions, View } from "react-native";
import Animated, { FadeOut } from "react-native-reanimated";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { MAX_CALENDAR_TEXT_SCALE } from "./calendar-blocks";
import { TIME_GUTTER_WIDTH_PT } from "./day-strip";

/** A new event's length, which the ghost block shows. */
const GHOST_MINUTES = 30;
const BAR_WIDTH_PT = 196;
/** With the reason under it, which is longer than the bar is wide. */
const BAR_WITH_REASON_WIDTH_PT = 280;
const BAR_HEIGHT_PT = 44;
const BAR_GAP_PT = 6;
/** Room kept for the reason's two lines when the bar goes above the block. */
const REASON_HEIGHT_PT = 48;
const SCREEN_MARGIN_PT = 8;
const EXIT_MS = 150;

/**
 * What a tap on an empty slot shows: an outline of the new block at that
 * slot, and a bar with "Event" and "Task" floating above it. It is drawn
 * over the grid's scrolling content, so it needs no modal and no backdrop;
 * the screen removes it on the next touch anywhere else.
 */
export function SlotChooser({
  column,
  dayWidth,
  eventBlockedReason,
  hourHeight,
  minutes,
  onEvent,
  onTask,
  scrollTop,
  slotLabel,
  timeLabel,
}: {
  /** The slot's day, counted from the first day in view. */
  column: number;
  dayWidth: number;
  /** Why a new event can't be made; "Event" is then off. */
  eventBlockedReason: string | null;
  /** An hour's height in points. */
  hourHeight: number;
  /** The slot's start, in minutes from midnight. */
  minutes: number;
  onEvent: () => void;
  onTask: () => void;
  /** How far the grid is scrolled, in points from midnight. */
  scrollTop: number;
  /** The slot as VoiceOver reads it, such as "Friday, Dec 4 at 1:00 PM". */
  slotLabel: string;
  /** The slot's start time, shown in the ghost block. */
  timeLabel: string;
}) {
  const { width: screenWidth } = useWindowDimensions();
  const top = (minutes / 60) * hourHeight;
  const height = (GHOST_MINUTES / 60) * hourHeight;
  const columnLeft = TIME_GUTTER_WIDTH_PT + column * dayWidth;

  const barWidth = eventBlockedReason ? BAR_WITH_REASON_WIDTH_PT : BAR_WIDTH_PT;
  const barLeft = Math.min(
    Math.max(columnLeft + (dayWidth - barWidth) / 2, SCREEN_MARGIN_PT),
    screenWidth - barWidth - SCREEN_MARGIN_PT
  );
  const roomAbove = top - scrollTop;
  const above =
    roomAbove >=
    BAR_HEIGHT_PT + BAR_GAP_PT + (eventBlockedReason ? REASON_HEIGHT_PT : 0);

  return (
    <Animated.View
      className="absolute inset-0"
      // It fades while an editor's sheet starts to rise, so the calendar is
      // never bare between the tap and the sheet.
      exiting={FadeOut.duration(EXIT_MS)}
      pointerEvents="box-none"
    >
      <View
        className="border-foreground bg-foreground/5 absolute rounded-[5px] border-[1.5px] px-1.5"
        pointerEvents="none"
        style={{
          height: height - 1,
          left: columnLeft + 1,
          top,
          width: dayWidth - 3,
        }}
      >
        <Text
          className="font-sans-medium text-foreground text-[11px] leading-[14px]"
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          numberOfLines={1}
        >
          {timeLabel}
        </Text>
      </View>

      <View
        className="absolute items-center gap-1"
        // A touch on the bar isn't a touch elsewhere, which removes it.
        onTouchStart={(event) => event.stopPropagation()}
        pointerEvents="box-none"
        style={[
          { left: barLeft, width: barWidth },
          above
            ? { bottom: 24 * hourHeight - top + BAR_GAP_PT }
            : { top: top + height + BAR_GAP_PT },
        ]}
      >
        <View
          className="bg-foreground flex-row rounded-full"
          style={{ height: BAR_HEIGHT_PT, width: BAR_WIDTH_PT }}
        >
          <Pressable
            accessibilityLabel={`New event, ${slotLabel}`}
            accessibilityRole="button"
            accessibilityState={{ disabled: eventBlockedReason !== null }}
            className={`flex-1 flex-row items-center justify-center gap-1.5 pl-1 active:opacity-60 ${eventBlockedReason ? "opacity-40" : ""}`}
            disabled={eventBlockedReason !== null}
            onPress={onEvent}
          >
            <Icon as={CalendarPlus} className="text-background" size={16} />
            <Text
              className="font-sans-medium text-background text-[15px]"
              maxFontSizeMultiplier={1.2}
            >
              Event
            </Text>
          </Pressable>
          <View className="bg-background/25 my-3 w-px" />
          <Pressable
            accessibilityLabel={`New task, ${slotLabel}`}
            accessibilityRole="button"
            className="flex-1 flex-row items-center justify-center gap-1.5 pr-1 active:opacity-60"
            onPress={onTask}
          >
            <Icon as={CircleCheck} className="text-background" size={16} />
            <Text
              className="font-sans-medium text-background text-[15px]"
              maxFontSizeMultiplier={1.2}
            >
              Task
            </Text>
          </Pressable>
        </View>
        {eventBlockedReason ? (
          <Text
            className="border-border bg-background text-muted-foreground overflow-hidden rounded-lg border px-2 py-1 text-center text-xs"
            maxFontSizeMultiplier={1.2}
            numberOfLines={2}
          >
            {eventBlockedReason}
          </Text>
        ) : null}
      </View>
    </Animated.View>
  );
}
