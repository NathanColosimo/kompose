import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import type {
  DayMetrics,
  WorkoutActivity,
} from "@kompose/state/atoms/day-data";
import {
  describeDayMetrics,
  shortCalories,
} from "@kompose/state/atoms/day-data";
import {
  normalizedGoogleColorsAtomFamily,
  resolveGoogleEventColors,
} from "@kompose/state/atoms/google-colors";
import type { PositionedItem } from "@kompose/state/collision-utils";
import { calculateCollisionLayout } from "@kompose/state/collision-utils";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { eventReply } from "@kompose/state/google-event-guests";
import { taskTagSwatch } from "@kompose/state/tag-colors";
import { formatDuration, formatTimeRange } from "@kompose/state/temporal-utils";
import type { WorkoutStatKey } from "@kompose/state/workout-stats";
import { workoutBlockStats } from "@kompose/state/workout-stats";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import {
  Activity,
  CalendarDays,
  Flame,
  Heart,
  HeartPulse,
  Moon,
  Mountain,
  Route,
  Utensils,
} from "lucide-react-native";
import { memo, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Temporal } from "temporal-polyfill";
import { tagIconMap } from "@/components/tags/tag-icon-map";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColorScheme } from "@/lib/color-scheme-context";
import { endPagePress, prefetchPage } from "@/lib/page-prefetch";
import { formatLongDay, formatShortDate } from "@/lib/time-format";
import { ALL_DAY_BAR_PT, allDayBarTop } from "./all-day-bars";
import type { BlockChange } from "./block-drag";
import { allDayDates } from "./block-drag";
import { minBlockHeight } from "./block-fit";
import { touchSlops } from "./block-touch";
import type { BlockDetail, BlockDrag } from "./calendar-blocks";
import {
  EventBlock,
  eventDetails,
  MAX_CALENDAR_TEXT_SCALE,
  minDrawnMinutes,
  TaskBlock,
  useCalendarTextScale,
} from "./calendar-blocks";
import type {
  DaySegment,
  GoogleEventSource,
  PositionedGoogleEvent,
  PositionedWorkout,
  SleepSegment,
  TaskSegment,
} from "./day-items";
import { eventKey, minutesFromMidnight, segmentEndMinutes } from "./day-items";
import type { Span } from "./title-pin";
import { clearSpans } from "./title-pin";

export const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const EVENT_BLOCK_INSET_PX = 1;
/** From this width a day header has room for two calorie counts in full. */
const WIDE_DAY_HEADER_PT = 150;

/** Workouts use one teal, matching the web's --workout. */
export const WORKOUT_COLOR = {
  dark: "hsl(176, 45%, 50%)",
  light: "hsl(178, 45%, 38%)",
};

/** Sleep uses one violet, matching the web's --sleep and --sleep-foreground. */
const SLEEP_COLOR = {
  dark: { band: "hsla(245, 40%, 65%, 0.15)", text: "hsl(245, 40%, 72%)" },
  light: { band: "hsla(245, 40%, 62%, 0.08)", text: "hsl(245, 45%, 50%)" },
};
/** From this width a sleep's label has room for its times too. */
const WIDE_SLEEP_LABEL_PT = 208;

/** From this height a block keeps its title in view while its top is scrolled away. */
const PINNED_TITLE_BLOCK_PT = 80;

/** Free strip on the right of each day for tapping to create; wider when there's room. */
export function createGutterPt(visibleDays: number): number {
  if (visibleDays >= 7) {
    return 4;
  }
  return visibleDays >= 3 ? 10 : 16;
}

function segmentMinutes({ segmentEnd, segmentStart }: DaySegment): number {
  return Math.round(segmentEnd.since(segmentStart).total({ unit: "minutes" }));
}

function blockTop(segment: DaySegment, hourHeight: number): number {
  return (
    (minutesFromMidnight(segment.segmentStart) / 60) * hourHeight +
    EVENT_BLOCK_INSET_PX / 2
  );
}

function blockHeight(minutes: number, hourHeight: number): number {
  const drawn = Math.max(minutes, minDrawnMinutes(hourHeight));
  return (drawn / 60) * hourHeight - EVENT_BLOCK_INSET_PX;
}

/** How far through the day it is, as a percentage of the column's height. */
function calculateTimePosition(timeZone: string): number {
  const now = Temporal.Now.zonedDateTimeISO(timeZone);
  return ((now.hour * 60 + now.minute) / (24 * 60)) * 100;
}

function CurrentTimeIndicator({
  part,
  timeZone,
}: {
  part: "dot" | "line";
  timeZone: string;
}) {
  const [topPosition, setTopPosition] = useState(() =>
    calculateTimePosition(timeZone)
  );

  useEffect(() => {
    setTopPosition(calculateTimePosition(timeZone));
    const interval = setInterval(() => {
      setTopPosition(calculateTimePosition(timeZone));
    }, 60_000);
    return () => clearInterval(interval);
  }, [timeZone]);

  return (
    <View
      className="pointer-events-none absolute right-0 left-0 flex-row items-center"
      // Centered on the time: the dot is 8pt tall, the line 2pt.
      style={{
        top: `${topPosition}%`,
        transform: [{ translateY: part === "dot" ? -4 : -1 }],
      }}
    >
      {part === "dot" ? (
        <View className="size-2 rounded-full bg-red-500" />
      ) : (
        <View className="h-0.5 flex-1 bg-red-500" />
      )}
    </View>
  );
}

export function useGoogleEventColors(source: GoogleEventSource) {
  const palette = useAtomValue(
    normalizedGoogleColorsAtomFamily(source.accountId)
  );
  const calendarPaletteColor =
    source.calendarColorId && palette?.calendar
      ? palette.calendar[source.calendarColorId]
      : undefined;
  return resolveGoogleEventColors({
    calendarBackgroundColor:
      source.calendarBackgroundColor ?? calendarPaletteColor?.background,
    calendarForegroundColor:
      source.calendarForegroundColor ?? calendarPaletteColor?.foreground,
    colorId: source.event.colorId,
    palette: palette?.event,
  });
}

function TimedGoogleEventBlock({
  drag,
  item,
  onPress,
  ...position
}: {
  areaWidth: number;
  clearSpans?: Span[];
  columnIndex?: number;
  columnSpan?: number;
  drag?: BlockDrag;
  hitSlop?: { bottom: number; top: number };
  hourHeight: number;
  item: PositionedGoogleEvent;
  minHeight?: number;
  onPress: () => void;
  onPressIn: () => void;
  onPressOut: () => void;
  stackDepth?: number;
  uncoveredMinutes?: number;
  totalColumns?: number;
  zIndex?: number;
}) {
  const { background } = useGoogleEventColors(item.source);
  const minutes = segmentMinutes(item);
  return (
    <EventBlock
      {...position}
      color={background}
      details={eventDetails(item.source.event)}
      drag={drag}
      end={item.end}
      height={blockHeight(minutes, position.hourHeight)}
      minutes={minutes}
      onPress={onPress}
      reply={eventReply(item.source.event)}
      start={item.start}
      title={item.source.event.summary || "(No title)"}
      top={blockTop(item, position.hourHeight)}
    />
  );
}

type DayBlock =
  | { id: string; segment: PositionedGoogleEvent; type: "google-event" }
  | { id: string; segment: TaskSegment; type: "task" }
  | { id: string; segment: PositionedWorkout; type: "workout" };

/** The label is on the longer part of a night's sleep only, and on every nap. */
function SleepBand({
  hourHeight,
  sleep,
  width,
}: {
  hourHeight: number;
  sleep: SleepSegment;
  width: number;
}) {
  const { isDarkColorScheme } = useColorScheme();
  const color = isDarkColorScheme ? SLEEP_COLOR.dark : SLEEP_COLOR.light;
  const inBedMinutes = Math.round(
    sleep.end.since(sleep.start).total({ unit: "minutes" })
  );
  const minutes = segmentMinutes(sleep);
  const duration = formatDuration(sleep.asleepMinutes ?? inBedMinutes);
  const kind = sleep.isNap ? "nap" : "asleep";
  const times = formatTimeRange(sleep.start, sleep.end);
  return (
    <View
      className="absolute right-0 left-0 items-center justify-center overflow-hidden rounded-sm p-1"
      pointerEvents="none"
      style={{
        backgroundColor: color.band,
        height: (minutes / 60) * hourHeight,
        top: (minutesFromMidnight(sleep.segmentStart) / 60) * hourHeight,
      }}
    >
      {sleep.isNap || minutes >= inBedMinutes / 2 ? (
        <View
          accessibilityLabel={`${duration} ${kind}, ${times}`}
          accessible
          className="bg-background/75 max-w-full flex-row items-center gap-1 rounded-md px-1.5 py-1"
        >
          <Icon as={Moon} color={color.text} size={12} />
          <Text
            className="shrink text-[11px] leading-[14px]"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
            numberOfLines={1}
            style={{ color: color.text }}
          >
            <Text
              className="font-sans-medium text-[11px] leading-[14px]"
              style={{ color: color.text }}
            >
              {duration}
            </Text>
            {` ${kind}`}
            {width >= WIDE_SLEEP_LABEL_PT ? ` · ${times}` : ""}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function taskDetails(task: TaskSelectDecoded): BlockDetail[] {
  const details: BlockDetail[] = [];
  const [first, ...rest] = task.tags;
  if (first) {
    details.push({
      icon: tagIconMap[first.icon],
      label: rest.length > 0 ? `${first.name} +${rest.length}` : first.name,
    });
  }
  if (task.dueDate) {
    details.push({
      icon: CalendarDays,
      label: `Due ${formatShortDate(task.dueDate)}`,
      needsLabel: true,
    });
  }
  return details;
}

/** Each workout number's icon, matching the web's. */
const WORKOUT_STAT_ICONS: Record<WorkoutStatKey, LucideIcon> = {
  averageHeartRate: Heart,
  distance: Route,
  elevationGain: Mountain,
  energyBurned: Flame,
  maxHeartRate: HeartPulse,
  strain: Activity,
};

export function workoutDetails(
  details: WorkoutActivity["details"]
): BlockDetail[] {
  return workoutBlockStats(details).map((stat) => ({
    icon: WORKOUT_STAT_ICONS[stat.key],
    label: stat.blockLabel,
    short: stat.short,
  }));
}

/** The web's bands. */
export function recoveryColor(score: number): string {
  if (score >= 67) {
    return "bg-emerald-500";
  }
  return score >= 34 ? "bg-amber-400" : "bg-red-500";
}

function dayHeaderLabel(
  day: Temporal.PlainDate,
  metrics: DayMetrics | undefined,
  isToday: boolean
): string {
  return [
    isToday ? "Today" : null,
    formatLongDay(day),
    ...(metrics ? describeDayMetrics(metrics) : []),
  ]
    .filter(Boolean)
    .join(", ");
}

export function hasDayStats(metrics: DayMetrics | undefined): boolean {
  return (
    metrics?.recovery_score !== undefined ||
    metrics?.strain !== undefined ||
    metrics?.sleep_performance !== undefined
  );
}

const DAY_HEADER_PAD_PT = 8;
const DAY_HEADER_DATE_PT = 24;
const DAY_HEADER_GAP_PT = 2;
const DAY_HEADER_STATS_PT = 14;

/** With its top and bottom borders (the 2); `scale` is the text scale. */
export function dayHeaderRowHeight(hasStats: boolean, scale: number): number {
  const stats = hasStats ? DAY_HEADER_GAP_PT + DAY_HEADER_STATS_PT * scale : 0;
  return 2 + 2 * DAY_HEADER_PAD_PT + DAY_HEADER_DATE_PT * scale + stats;
}

function DayStats({ metrics }: { metrics: DayMetrics }) {
  const scale = useCalendarTextScale();
  // The day header reads these out; see dayHeaderLabel. An item that
  // doesn't fit the column wraps out of sight.
  return (
    <View
      className="flex-row flex-wrap items-center justify-center gap-x-2 overflow-hidden"
      style={{ height: DAY_HEADER_STATS_PT * scale }}
    >
      {metrics.recovery_score === undefined ? null : (
        <View className="flex-row items-center gap-1">
          <View
            className={`size-1.5 rounded-full ${recoveryColor(metrics.recovery_score)}`}
          />
          <Text
            className="text-muted-foreground text-[10px]"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          >
            {metrics.recovery_score}%
          </Text>
        </View>
      )}
      {metrics.strain === undefined ? null : (
        <View className="flex-row items-center gap-0.5">
          <Icon as={Activity} className="text-muted-foreground" size={10} />
          <Text
            className="text-muted-foreground text-[10px]"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          >
            {metrics.strain.toFixed(1)}
          </Text>
        </View>
      )}
      {metrics.sleep_performance === undefined ? null : (
        <View className="flex-row items-center gap-0.5">
          <Icon as={Moon} className="text-muted-foreground" size={10} />
          <Text
            className="text-muted-foreground text-[10px]"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          >
            {Math.round(metrics.sleep_performance)}%
          </Text>
        </View>
      )}
    </View>
  );
}

function DayCalories({
  metrics,
  short,
}: {
  metrics: DayMetrics | undefined;
  short: boolean;
}) {
  const scale = useCalendarTextScale();
  const items = [
    { icon: Flame, key: "burned", value: metrics?.energy_burned_kcal },
    { icon: Utensils, key: "eaten", value: metrics?.energy_eaten_kcal },
  ].filter((item) => item.value !== undefined);
  // An empty view would still take the row's gap and push the date off center.
  if (items.length === 0) {
    return null;
  }
  return (
    <View
      className="shrink flex-row flex-wrap items-center gap-x-1 overflow-hidden"
      style={{ height: 14 * scale }}
    >
      {items.map(({ icon, key, value }) =>
        value === undefined ? null : (
          <View className="flex-row items-center gap-px" key={key}>
            <Icon as={icon} className="text-muted-foreground" size={10} />
            <Text
              className="text-muted-foreground text-[10px]"
              maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
            >
              {short ? shortCalories(value) : Math.round(value)}
            </Text>
          </View>
        )
      )}
    </View>
  );
}

function DayNumber({ day, isToday }: { day: number; isToday: boolean }) {
  const size = DAY_HEADER_DATE_PT * useCalendarTextScale();
  return (
    <View
      className={`items-center justify-center rounded-full px-1 ${isToday ? "bg-primary" : ""}`}
      style={{ height: size, minWidth: size }}
    >
      <Text
        className={`font-sans-medium text-sm ${isToday ? "text-primary-foreground" : "text-foreground"}`}
        maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
      >
        {day}
      </Text>
    </View>
  );
}

function WeekDayHeader({
  day,
  isToday,
  onOpenDay,
}: {
  day: Temporal.PlainDate;
  isToday: boolean;
  onOpenDay: (day: Temporal.PlainDate) => void;
}) {
  const textScale = useCalendarTextScale();
  return (
    <Pressable
      accessibilityHint="Opens this day"
      accessibilityLabel={dayHeaderLabel(day, undefined, isToday)}
      accessibilityRole="button"
      accessible
      className={`border-border active:bg-foreground/10 flex-1 flex-row items-start justify-center gap-1 border-r ${isToday ? "bg-foreground/[0.03]" : ""}`}
      onPress={() => onOpenDay(day)}
      style={{ paddingTop: DAY_HEADER_PAD_PT }}
    >
      <Text
        className={`text-[12px] ${isToday ? "font-sans-medium text-foreground" : "text-muted-foreground"}`}
        maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
        style={{ lineHeight: DAY_HEADER_DATE_PT * textScale }}
      >
        {day.toLocaleString(undefined, { weekday: "narrow" })}
      </Text>
      <DayNumber day={day.day} isToday={isToday} />
    </Pressable>
  );
}

/**
 * The date is at the top, so it stays put while the row grows for the line
 * of numbers; the screen sets the row's height (`dayHeaderRowHeight`).
 */
export const DayHeader = memo(function DayHeaderInner({
  dayKey,
  dayWidth,
  inWeek,
  isToday,
  metrics,
  onOpenDay,
  onOpenNumbers,
}: {
  /** YYYY-MM-DD. */
  dayKey: string;
  dayWidth: number;
  inWeek: boolean;
  isToday: boolean;
  metrics: DayMetrics | undefined;
  onOpenDay: (day: Temporal.PlainDate) => void;
  onOpenNumbers: (dayKey: string) => void;
}) {
  const day = Temporal.PlainDate.from(dayKey);
  if (inWeek) {
    return <WeekDayHeader day={day} isToday={isToday} onOpenDay={onOpenDay} />;
  }
  return (
    <Pressable
      accessibilityHint={metrics ? "Opens this day's numbers" : undefined}
      accessibilityLabel={dayHeaderLabel(day, metrics, isToday)}
      accessibilityRole="button"
      accessible
      className={`border-border flex-1 items-center border-r px-0.5 ${isToday ? "bg-foreground/[0.03]" : ""} ${metrics ? "active:bg-foreground/10" : ""}`}
      onPress={metrics ? () => onOpenNumbers(dayKey) : undefined}
      style={{ gap: DAY_HEADER_GAP_PT, paddingTop: DAY_HEADER_PAD_PT }}
    >
      <View className="max-w-full flex-row items-center gap-1.5">
        <Text
          className={`text-sm ${isToday ? "font-sans-medium text-foreground" : "text-muted-foreground"}`}
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
        >
          {day.toLocaleString(undefined, { weekday: "short" })}
        </Text>
        <DayNumber day={day.day} isToday={isToday} />
        <DayCalories metrics={metrics} short={dayWidth < WIDE_DAY_HEADER_PT} />
      </View>
      {metrics && hasDayStats(metrics) ? <DayStats metrics={metrics} /> : null}
    </Pressable>
  );
});

/**
 * Drawn once behind the strip of days. Drawn by each day they were 360 views
 * with the pages either side, and a view switch drew 10 to 30 ms later.
 */
export const HourLines = memo(function HourLinesInner({
  hourHeight,
  left,
}: {
  hourHeight: number;
  left: number;
}) {
  return (
    <View
      className="absolute top-0 right-0 bottom-0"
      pointerEvents="none"
      style={{ left }}
    >
      {HOURS.map((hour) => (
        <View
          className="border-border absolute right-0 left-0 border-t"
          key={hour}
          style={{ top: hour * hourHeight }}
        />
      ))}
    </View>
  );
});

/** Memoized: its props must stay the same while the calendar pages. */
export const DayColumn = memo(function DayColumnInner({
  dayKey,
  dayWidth,
  events,
  hourHeight,
  isToday,
  liftedId,
  onBlockHeld,
  onBlockLetGo,
  onCreateAt,
  onDragEvent,
  onDragTask,
  onOpenEvent,
  onOpenTask,
  onOpenWorkout,
  onPrepareEvent,
  onToggleTask,
  sleeps,
  tasks,
  timeZone,
  visibleDays,
  workouts,
}: {
  /** YYYY-MM-DD. */
  dayKey: string;
  dayWidth: number;
  events: PositionedGoogleEvent[];
  hourHeight: number;
  isToday: boolean;
  /** A task's id or an event's key. */
  liftedId: string | null;
  /** With the event, whose series then loads. */
  onBlockHeld: (
    day: Temporal.PlainDate,
    id: string,
    event?: GoogleEventSource
  ) => void;
  /** `lifted`: the drag changed nothing, so the block stays lifted. */
  onBlockLetGo: (lifted: boolean) => void;
  onCreateAt: (day: Temporal.PlainDate, minutes: number) => void;
  /** `putBack` undraws a change that isn't saved. */
  onDragEvent: (
    event: PositionedGoogleEvent,
    change: BlockChange,
    putBack: () => void
  ) => void;
  onDragTask: (
    task: TaskSegment,
    change: BlockChange,
    putBack: () => void
  ) => void;
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: TaskSelectDecoded) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  /** A finger came down on an event: its page is built (`prefetchPage`). */
  onPrepareEvent: (source: GoogleEventSource) => void;
  sleeps: SleepSegment[];
  onToggleTask: (task: TaskSelectDecoded) => void;
  tasks: TaskSegment[];
  timeZone: string;
  visibleDays: number;
  workouts: PositionedWorkout[];
}) {
  const { isDarkColorScheme } = useColorScheme();
  const textScale = useCalendarTextScale();
  const day = Temporal.PlainDate.from(dayKey);
  const createGutter = createGutterPt(visibleDays);
  // Its border and the create strip aren't for blocks.
  const areaWidth = dayWidth - 1 - createGutter;
  const collisionItem = (
    segment: DaySegment,
    id: string,
    type: PositionedItem["type"]
  ): PositionedItem => ({
    endMinutes: segmentEndMinutes(segment),
    id,
    startMinutes: minutesFromMidnight(segment.segmentStart),
    type,
  });
  const blocks = [
    ...tasks.map((segment) => ({
      id: segment.task.id,
      segment,
      type: "task" as const,
    })),
    ...events.map((segment) => ({
      id: eventKey(segment.source),
      segment,
      type: "google-event" as const,
    })),
    ...workouts.map((segment) => ({
      id: `workout-${segment.id}`,
      segment,
      type: "workout" as const,
    })),
  ];
  // Cover is measured against each block's drawn length (blockHeight).
  const layouts = calculateCollisionLayout(
    blocks.map(({ id, segment, type }) => collisionItem(segment, id, type)),
    { minDrawnMinutes: minDrawnMinutes(hourHeight) }
  );
  const tops = blocks.map(({ segment }) => blockTop(segment, hourHeight));
  const frames = new Map(
    blocks.map(({ id, segment }) => {
      const top = blockTop(segment, hourHeight);
      const minHeight = minBlockHeight({
        gap: EVENT_BLOCK_INSET_PX,
        top,
        tops,
      });
      const height = blockHeight(segmentMinutes(segment), hourHeight);
      return [
        id,
        { bottom: top + Math.max(height, minHeight), id, minHeight, top },
      ];
    })
  );
  const slops = touchSlops([...frames.values()]);
  const clearSpansOf = (id: string) => {
    const frame = frames.get(id);
    const depth = layouts.get(id)?.stackDepth ?? 0;
    if (!frame || frame.bottom - frame.top < PINNED_TITLE_BLOCK_PT) {
      return;
    }
    return clearSpans(
      frame.bottom - frame.top,
      [...frames.values()]
        .filter(
          (over) =>
            (layouts.get(over.id)?.stackDepth ?? 0) > depth &&
            over.top < frame.bottom &&
            over.bottom > frame.top
        )
        .map((over) => ({
          bottom: over.bottom - frame.top,
          top: over.top - frame.top,
        }))
    );
  };
  // Same edges as the all-day row's bars, inside their 1pt ring.
  const barInset = { left: 1, right: createGutter + 2 };
  // In the all-day row an event is a bar over the days it covers, and a
  // task a bar on the day it is carried to.
  const dragOf = (
    id: string,
    segment: DayBlock["segment"],
    onDrop: (change: BlockChange, putBack: () => void) => void,
    what: BlockDrag["carry"]["what"]
  ): BlockDrag => {
    const allDay =
      "source" in what ? allDayDates(segment.start, segment.end) : null;
    const days = allDay ? allDay.start.until(allDay.end).days : 1;
    return {
      carry: {
        from: {
          end: segment.end,
          start: segment.start,
          top: minutesFromMidnight(segment.segmentStart),
        },
        id,
        what,
      },
      // An overnight item's start is dragged on the day it starts, and its
      // end on the day it ends.
      edges: [
        ...(segment.segmentStart.equals(segment.start)
          ? ["start" as const]
          : []),
        ...(segment.segmentEnd.equals(segment.end) ? ["end" as const] : []),
      ],
      endMinutes: segmentEndMinutes(segment),
      lifted: liftedId === id,
      onEnd: (change, putBack) => {
        onBlockLetGo(change === null);
        if (change) {
          onDrop(change, putBack);
        }
      },
      onHold: () =>
        onBlockHeld(day, id, "source" in what ? what.source : undefined),
      row: {
        row: {
          height: ALL_DAY_BAR_PT * textScale,
          left: barInset.left,
          top: allDayBarTop(0, textScale),
          width: days * dayWidth - barInset.left - barInset.right,
        },
        // The day of its bar the finger has: an overnight event's second
        // day is its bar's second.
        rowDay: allDay ? allDay.start.until(day).days : 0,
      },
      startMinutes: minutesFromMidnight(segment.segmentStart),
    };
  };

  return (
    <Pressable
      // Not one accessibility element, so VoiceOver reaches each block's
      // own controls inside the column.
      accessible={false}
      className="border-border relative border-r"
      onPress={(event) =>
        onCreateAt(day, (event.nativeEvent.locationY / hourHeight) * 60)
      }
      style={{ height: 24 * hourHeight }}
    >
      {sleeps.map((sleep) => (
        <SleepBand
          hourHeight={hourHeight}
          key={sleep.id}
          sleep={sleep}
          width={dayWidth}
        />
      ))}

      {isToday ? (
        <CurrentTimeIndicator part="line" timeZone={timeZone} />
      ) : null}

      <View
        pointerEvents="box-none"
        style={{
          bottom: 0,
          left: 0,
          position: "absolute",
          right: createGutter,
          top: 0,
        }}
      >
        {events.map((event) => (
          <TimedGoogleEventBlock
            areaWidth={areaWidth}
            clearSpans={clearSpansOf(eventKey(event.source))}
            drag={
              calendarEventEditBlockReason(
                event.source.event,
                event.source.accessRole
              ) === null
                ? dragOf(
                    eventKey(event.source),
                    event,
                    (change, putBack) => onDragEvent(event, change, putBack),
                    { source: event.source }
                  )
                : undefined
            }
            hitSlop={slops.get(eventKey(event.source))}
            hourHeight={hourHeight}
            item={event}
            // With its times, so a dragged event is a new block; see
            // `BlockDrag.onEnd`.
            key={`${eventKey(event.source)}-${event.start.epochMilliseconds}-${event.end.epochMilliseconds}`}
            minHeight={frames.get(eventKey(event.source))?.minHeight}
            onPress={() => onOpenEvent(event.source)}
            onPressIn={() => onPrepareEvent(event.source)}
            onPressOut={endPagePress}
            {...layouts.get(eventKey(event.source))}
          />
        ))}

        {workouts.map((workout) => {
          const minutes = segmentMinutes(workout);
          return (
            <EventBlock
              areaWidth={areaWidth}
              clearSpans={clearSpansOf(`workout-${workout.id}`)}
              color={
                isDarkColorScheme ? WORKOUT_COLOR.dark : WORKOUT_COLOR.light
              }
              details={workoutDetails(workout.details)}
              end={workout.end}
              height={blockHeight(minutes, hourHeight)}
              hitSlop={slops.get(`workout-${workout.id}`)}
              hourHeight={hourHeight}
              key={workout.id}
              minHeight={frames.get(`workout-${workout.id}`)?.minHeight}
              minutes={minutes}
              onPress={() => onOpenWorkout(workout)}
              start={workout.start}
              title={workout.title || "Workout"}
              top={blockTop(workout, hourHeight)}
              {...layouts.get(`workout-${workout.id}`)}
            />
          );
        })}

        {tasks.map((segment) => {
          const { end, start, task } = segment;
          const minutes = segmentMinutes(segment);
          return (
            <TaskBlock
              areaWidth={areaWidth}
              clearSpans={clearSpansOf(task.id)}
              color={taskTagSwatch(task.tags)}
              description={task.description}
              details={taskDetails(task)}
              done={task.status === "done"}
              drag={dragOf(
                task.id,
                segment,
                (change, putBack) => onDragTask(segment, change, putBack),
                { task }
              )}
              end={end}
              height={blockHeight(minutes, hourHeight)}
              hitSlop={slops.get(task.id)}
              hourHeight={hourHeight}
              key={`${task.id}-${start.epochMilliseconds}-${end.epochMilliseconds}`}
              minHeight={frames.get(task.id)?.minHeight}
              minutes={minutes}
              onPress={() => onOpenTask(task)}
              onPressIn={() => prefetchPage(`/task/${task.id}`)}
              onPressOut={endPagePress}
              onToggleDone={() => onToggleTask(task)}
              start={start}
              title={task.title}
              top={blockTop(segment, hourHeight)}
              {...layouts.get(task.id)}
            />
          );
        })}
      </View>

      {isToday ? <CurrentTimeIndicator part="dot" timeZone={timeZone} /> : null}
    </Pressable>
  );
});
