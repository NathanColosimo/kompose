import type { DaySegment } from "@kompose/state/day-items";
import {
  minutesFromMidnight,
  segmentEndMinutes,
} from "@kompose/state/day-items";
import type { LucideIcon } from "lucide-react-native";
import CalendarPlus from "lucide-react-native/icons/calendar-plus";
import CircleCheck from "lucide-react-native/icons/circle-check";
import Inbox from "lucide-react-native/icons/inbox";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import Animated, { FadeIn, FadeOut, Keyframe } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useInspectorOver } from "@/components/workspace/workspace";
import { EASE_OUT } from "@/lib/easing";
import { usePaneSize } from "@/lib/layout";
import { endPagePress } from "@/lib/page-prefetch";
import {
  MAX_CALENDAR_TEXT_SCALE,
  useCalendarTextScale,
} from "./calendar-blocks";
import { TIME_GUTTER_WIDTH_PT } from "./day-strip";
import { chooserBarPlace } from "./slot-placement";

/** A new event's length, which the ghost block shows. */
const GHOST_MINUTES = 30;
/** The bar with "Event", "Task" and "Pick a task" in a row. */
const BAR_WIDTH_PT = 296;
/** The part for a task there already, whose words are the longest. */
const EXISTING_WIDTH_PT = 128;
const BAR_HEIGHT_PT = 44;
/** At a larger text size than this the bar is too narrow for its words. */
const MAX_ROW_TEXT_SCALE = 1.2;
/**
 * A row of the column the three take, one under another, in one day's width.
 * The column's sizes are at the default text size: it grows with its words.
 */
const COLUMN_ROW_PT = 36;
/** Holds "Pick a task" beside its icon: in the week, the column is wider than the slot's day. */
const COLUMN_MIN_PT = 116;
/** A day narrower than this (the week's) has its ghost block fill it. */
const NARROW_DAY_PT = 72;
const BAR_GAP_PT = 6;
/** The bar and the ghost block keep this far from the edges of the days' area. */
const SCREEN_MARGIN_PT = 16;

const ENTER_MS = 130;
/** The bar grows out of the slot: its transform origin is the slot's side. */
const BAR_ENTERING = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.9 }] },
  100: { easing: EASE_OUT, opacity: 1, transform: [{ scale: 1 }] },
}).duration(ENTER_MS);
const DISMISSED = FadeOut.duration(100);
/**
 * After a choice the chooser stays while the editor's page slides in over
 * it, so the calendar is never bare between the tap and the page.
 */
const CHOSEN = FadeOut.delay(300).duration(100);

type Choice = "event" | "existing" | "task";

const useColumnScale = () => Math.max(1, useCalendarTextScale());

/** A word beside its icon: three icons alone didn't say what they did. */
function BarPart({
  accessibilityHint,
  accessibilityLabel,
  className,
  icon,
  inColumn,
  isLit,
  label,
  onPress,
  onPressIn,
  width,
}: {
  accessibilityHint?: string;
  accessibilityLabel: string;
  className: string;
  icon: LucideIcon;
  inColumn: boolean;
  isLit: boolean;
  label: string;
  onPress: () => void;
  /** Builds the page it opens while the finger is down (`prefetchPage`). */
  onPressIn?: () => void;
  /** Its width where it isn't a share of the bar. */
  width?: number;
}) {
  const columnScale = useColumnScale();
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      className={`active:bg-muted flex-row items-center gap-1.5 ${inColumn ? "px-2.5" : "justify-center"} ${isLit ? "bg-muted" : ""} ${className}`}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressIn ? endPagePress : undefined}
      style={inColumn ? { height: COLUMN_ROW_PT * columnScale } : { width }}
    >
      <Icon
        as={icon}
        className="text-foreground"
        size={inColumn ? 15 * columnScale : 16}
      />
      <Text
        className={`font-sans-medium ${inColumn ? "text-[13px]" : "text-[15px]"}`}
        maxFontSizeMultiplier={
          inColumn ? MAX_CALENDAR_TEXT_SCALE : MAX_ROW_TEXT_SCALE
        }
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Drawn in the grid's scrolling content, with no backdrop: the screen
 * removes it on the next touch anywhere else.
 */
export function SlotChooser({
  column,
  dayWidth,
  eventBlockedReason,
  hourHeight,
  minutes,
  onEvent,
  onExisting,
  onExistingPressIn,
  onTask,
  onTaskPressIn,
  scrollTop,
  segments,
  slotLabel,
  timeLabel,
  viewportHeight,
}: {
  /** The slot's day, counted from the first day in view. */
  column: number;
  dayWidth: number;
  /** Why a new event can't be made; "Event" is then dimmed and says so. */
  eventBlockedReason: string | null;
  hourHeight: number;
  /** The slot's start, in minutes from midnight. */
  minutes: number;
  onEvent: () => void;
  /** Opens the list of tasks that have no time, to put one at the slot. */
  onExisting: () => void;
  onExistingPressIn: () => void;
  onTask: () => void;
  onTaskPressIn: () => void;
  /** How far the grid is scrolled, in points from midnight. */
  scrollTop: number;
  /** The timed items of each day in view, which the bar keeps off. */
  segments: DaySegment[][];
  /** The slot as VoiceOver reads it, such as "Friday, Dec 4 at 1:00 PM". */
  slotLabel: string;
  timeLabel: string;
  /** The height of the grid's part on screen, tab bar included. */
  viewportHeight: number;
}) {
  const screenWidth = usePaneSize().width - useInspectorOver();
  // The grid runs under the tab bar, which the bottom inset is as tall as.
  const { bottom: tabBarHeight } = useSafeAreaInsets();
  const [chosen, setChosen] = useState<Choice | null>(null);
  const columnScale = useColumnScale();
  const columnHeight = 3 * COLUMN_ROW_PT * columnScale;
  const top = (minutes / 60) * hourHeight;
  const height = (GHOST_MINUTES / 60) * hourHeight;
  // The ghost block's place: the last day's column ends at the screen's edge.
  const columnLeft = TIME_GUTTER_WIDTH_PT + column * dayWidth;
  const slotLeft = columnLeft + 1;
  const slotWidth =
    dayWidth - 1 - (dayWidth < NARROW_DAY_PT ? 3 : SCREEN_MARGIN_PT);

  // Centred on the slot's day, as far as the days' own area lets it: the
  // hour labels stay in view.
  const wide = {
    left: Math.min(
      Math.max(
        columnLeft + (dayWidth - BAR_WIDTH_PT) / 2,
        TIME_GUTTER_WIDTH_PT + SCREEN_MARGIN_PT
      ),
      screenWidth - BAR_WIDTH_PT - SCREEN_MARGIN_PT
    ),
    width: BAR_WIDTH_PT,
  };
  // As wide as the slot's day, whose blocks it is kept off; the last day's
  // stops short of the screen's edge, as its slot does. A week's day is too
  // narrow for its words: there it covers the days beside it too.
  const narrowWidth = Math.max(
    Math.min(
      column < segments.length - 1 ? dayWidth - 3 : slotWidth,
      BAR_WIDTH_PT
    ),
    COLUMN_MIN_PT * columnScale
  );
  const narrow = {
    left: Math.min(slotLeft, screenWidth - narrowWidth - SCREEN_MARGIN_PT),
    width: narrowWidth,
  };
  const dayAt = (x: number) =>
    Math.floor((x - TIME_GUTTER_WIDTH_PT) / dayWidth);
  const blocksUnder = ({ left, width }: typeof wide) =>
    segments
      .slice(Math.max(0, dayAt(left)), dayAt(left + width - 1) + 1)
      .flat()
      .map((segment) => ({
        bottom: (segmentEndMinutes(segment) / 60) * hourHeight,
        top: (minutesFromMidnight(segment.segmentStart) / 60) * hourHeight,
      }));
  const stacked = {
    blocks: blocksUnder(narrow),
    height: columnHeight + BAR_GAP_PT,
  };
  const rowFits = columnScale <= MAX_ROW_TEXT_SCALE;
  const place = chooserBarPlace({
    forms: rowFits
      ? [
          { blocks: blocksUnder(wide), height: BAR_HEIGHT_PT + BAR_GAP_PT },
          stacked,
        ]
      : [stacked],
    slot: { bottom: top + height, top },
    visible: {
      bottom: scrollTop + viewportHeight - tabBarHeight,
      top: scrollTop,
    },
  });
  const inColumn = !rowFits || place.form === 1;
  const bar = inColumn ? narrow : wide;
  const barHeight = inColumn ? columnHeight : BAR_HEIGHT_PT;
  const barPosition =
    place.side === "above"
      ? { top: top - BAR_GAP_PT - barHeight, transformOrigin: "bottom" }
      : { top: top + height + BAR_GAP_PT, transformOrigin: "top" };
  const divider = inColumn ? (
    <View className="bg-border mx-2.5 h-px" />
  ) : (
    <View
      className="bg-border w-px"
      style={{ marginVertical: barHeight / 4 }}
    />
  );
  const choose = (choice: Choice, open: () => void) => {
    setChosen(choice);
    open();
  };

  return (
    <Animated.View
      className="absolute inset-0"
      exiting={chosen ? CHOSEN : DISMISSED}
      pointerEvents="box-none"
    >
      <Animated.View
        className="border-foreground bg-foreground/5 absolute rounded-[5px] border-[1.5px] px-1.5"
        entering={FadeIn.duration(ENTER_MS)}
        pointerEvents="none"
        style={{ height: height - 1, left: slotLeft, top, width: slotWidth }}
      >
        <Text
          // A week's narrow day holds "10:30 AM" a little smaller.
          adjustsFontSizeToFit
          className="font-sans-medium text-foreground text-[11px] leading-[14px]"
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          minimumFontScale={0.75}
          numberOfLines={1}
        >
          {timeLabel}
        </Text>
      </Animated.View>

      <Animated.View
        className={`border-border bg-card absolute overflow-hidden border shadow-lg shadow-black/20 ${inColumn ? "rounded-[14px]" : "flex-row rounded-full"}`}
        entering={BAR_ENTERING}
        // A touch on the bar isn't a touch elsewhere, which removes it.
        onTouchStart={(event) => event.stopPropagation()}
        style={[
          { height: barHeight, left: bar.left, width: bar.width },
          barPosition,
        ]}
      >
        <BarPart
          accessibilityHint={eventBlockedReason ?? undefined}
          accessibilityLabel={`New event, ${slotLabel}`}
          className={`${inColumn ? "" : "flex-1 pl-1"} ${eventBlockedReason ? "opacity-40" : ""}`}
          icon={CalendarPlus}
          inColumn={inColumn}
          isLit={chosen === "event"}
          label="Event"
          onPress={() =>
            eventBlockedReason
              ? Alert.alert("Can't make an event", eventBlockedReason)
              : choose("event", onEvent)
          }
        />
        {divider}
        <BarPart
          accessibilityLabel={`New task, ${slotLabel}`}
          className={inColumn ? "" : "flex-1"}
          icon={CircleCheck}
          inColumn={inColumn}
          isLit={chosen === "task"}
          label="Task"
          onPress={() => choose("task", onTask)}
          onPressIn={onTaskPressIn}
        />
        {divider}
        <BarPart
          accessibilityLabel={`Schedule an existing task, ${slotLabel}`}
          className={inColumn ? "" : "pr-1"}
          icon={Inbox}
          inColumn={inColumn}
          isLit={chosen === "existing"}
          label="Pick a task"
          onPress={() => choose("existing", onExisting)}
          onPressIn={onExistingPressIn}
          width={EXISTING_WIDTH_PT}
        />
      </Animated.View>
    </Animated.View>
  );
}
