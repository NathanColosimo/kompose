import type { LucideIcon } from "lucide-react-native";
import { CalendarPlus, CircleCheck } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  Keyframe,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { MAX_CALENDAR_TEXT_SCALE } from "./calendar-blocks";
import type { DaySegment } from "./day-items";
import { minutesFromMidnight, segmentEndMinutes } from "./day-items";
import { TIME_GUTTER_WIDTH_PT } from "./day-strip";
import { chooserBarPlace } from "./slot-placement";

/** A new event's length, which the ghost block shows. */
const GHOST_MINUTES = 30;
/** The bar with "Event" and "Task" written out; a narrower one shows icons only. */
const BAR_WIDTH_PT = 196;
const BAR_HEIGHT_PT = 44;
/** Inside a slot the bar is as tall as the slot, but no less than a block's touch target. */
const MIN_BAR_HEIGHT_PT = 32;
const BAR_GAP_PT = 6;
/** The bar and the ghost block keep this far from the edges of the days' area. */
const SCREEN_MARGIN_PT = 16;

/** The app's ease-out for something appearing. */
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const ENTER_MS = 130;
/** The bar grows out of the slot: its transform origin is the slot's side. */
const BAR_ENTERING = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.9 }] },
  100: { easing: EASE_OUT, opacity: 1, transform: [{ scale: 1 }] },
}).duration(ENTER_MS);
const DISMISSED = FadeOut.duration(100);
/**
 * After a choice the chooser stays, the chosen half lit, while the editor's
 * page slides in over it, so the calendar is never bare between the tap and
 * the page.
 */
const CHOSEN = FadeOut.delay(300).duration(100);

type Choice = "event" | "task";

/** One half of the bar. Without a `label` its icon stands alone. */
function BarHalf({
  accessibilityHint,
  accessibilityLabel,
  className,
  icon,
  isLit,
  label,
  onPress,
}: {
  accessibilityHint?: string;
  accessibilityLabel: string;
  className: string;
  icon: LucideIcon;
  /** The half that was chosen stays lit. */
  isLit: boolean;
  label: string | null;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      className={`active:bg-background/25 flex-1 flex-row items-center justify-center gap-1.5 ${isLit ? "bg-background/25" : ""} ${className}`}
      onPress={onPress}
    >
      <Icon as={icon} className="text-background" size={label ? 16 : 18} />
      {label ? (
        <Text
          className="font-sans-medium text-background text-[15px]"
          maxFontSizeMultiplier={1.2}
        >
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

/**
 * What a tap on an empty slot shows: an outline of the new block at that
 * slot, and a bar with "Event" and "Task". The bar floats above or below
 * the slot where that covers no block, as narrow as the slot's own day
 * (icons only) when a wider one would cover a neighbour's, and otherwise
 * sits inside the slot (`chooserBarPlace`). It is drawn over the grid's
 * scrolling content, so it needs no modal and no backdrop; the screen
 * removes it on the next touch anywhere else.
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
  /** An hour's height in points. */
  hourHeight: number;
  /** The slot's start, in minutes from midnight. */
  minutes: number;
  onEvent: () => void;
  onTask: () => void;
  /** How far the grid is scrolled, in points from midnight. */
  scrollTop: number;
  /** The timed items of each day in view, which the bar keeps off. */
  segments: DaySegment[][];
  /** The slot as VoiceOver reads it, such as "Friday, Dec 4 at 1:00 PM". */
  slotLabel: string;
  /** The slot's start time, shown in the ghost block. */
  timeLabel: string;
  /** The height of the grid's part on screen, tab bar included. */
  viewportHeight: number;
}) {
  const { width: screenWidth } = useWindowDimensions();
  // The grid runs under the tab bar, which the bottom inset is as tall as.
  const { bottom: tabBarHeight } = useSafeAreaInsets();
  const [chosen, setChosen] = useState<Choice | null>(null);
  const top = (minutes / 60) * hourHeight;
  const height = (GHOST_MINUTES / 60) * hourHeight;
  // The ghost block's place: the last day's column ends at the screen's edge.
  const columnLeft = TIME_GUTTER_WIDTH_PT + column * dayWidth;
  const slotLeft = columnLeft + 1;
  const slotWidth = dayWidth - 1 - SCREEN_MARGIN_PT;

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
  const narrowWidth = Math.min(slotWidth, BAR_WIDTH_PT);
  const narrow = {
    left: slotLeft + (slotWidth - narrowWidth) / 2,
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
  const place = chooserBarPlace({
    barHeight: BAR_HEIGHT_PT + BAR_GAP_PT,
    forms: [blocksUnder(wide), blocksUnder(narrow)],
    slot: { bottom: top + height, top },
    visible: {
      bottom: scrollTop + viewportHeight - tabBarHeight,
      top: scrollTop,
    },
  });
  const bar = place?.form === 0 ? wide : narrow;
  const barHeight = place
    ? BAR_HEIGHT_PT
    : Math.min(Math.max(height, MIN_BAR_HEIGHT_PT), BAR_HEIGHT_PT);
  const barPosition = () => {
    if (!place) {
      return { top: top + (height - barHeight) / 2, transformOrigin: "center" };
    }
    return place.side === "above"
      ? { top: top - BAR_GAP_PT - barHeight, transformOrigin: "bottom" }
      : { top: top + height + BAR_GAP_PT, transformOrigin: "top" };
  };
  const hasLabels = bar.width >= BAR_WIDTH_PT;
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
      {/* Not under a bar that covers it whole, which its corners would
          show around. */}
      {place || bar.width < slotWidth ? (
        <Animated.View
          className="border-foreground bg-foreground/5 absolute rounded-[5px] border-[1.5px] px-1.5"
          entering={FadeIn.duration(ENTER_MS)}
          pointerEvents="none"
          style={{ height: height - 1, left: slotLeft, top, width: slotWidth }}
        >
          <Text
            className="font-sans-medium text-foreground text-[11px] leading-[14px]"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
            numberOfLines={1}
          >
            {timeLabel}
          </Text>
        </Animated.View>
      ) : null}

      <Animated.View
        className="bg-foreground absolute flex-row overflow-hidden rounded-full"
        entering={BAR_ENTERING}
        // A touch on the bar isn't a touch elsewhere, which removes it.
        onTouchStart={(event) => event.stopPropagation()}
        style={[
          { height: barHeight, left: bar.left, width: bar.width },
          barPosition(),
        ]}
      >
        <BarHalf
          accessibilityHint={eventBlockedReason ?? undefined}
          accessibilityLabel={`New event, ${slotLabel}`}
          className={`pl-1 ${eventBlockedReason ? "opacity-40" : ""}`}
          icon={CalendarPlus}
          isLit={chosen === "event"}
          label={hasLabels ? "Event" : null}
          onPress={() =>
            eventBlockedReason
              ? Alert.alert("Can't make an event", eventBlockedReason)
              : choose("event", onEvent)
          }
        />
        <View
          className="bg-background/25 w-px"
          style={{ marginVertical: barHeight / 4 }}
        />
        <BarHalf
          accessibilityLabel={`New task, ${slotLabel}`}
          className="pr-1"
          icon={CircleCheck}
          isLit={chosen === "task"}
          label={hasLabels ? "Task" : null}
          onPress={() => choose("task", onTask)}
        />
      </Animated.View>
    </Animated.View>
  );
}
