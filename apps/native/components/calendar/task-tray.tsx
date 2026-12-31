import { Button, Host, Image } from "@expo/ui/swift-ui";
import {
  accessibilityHint,
  accessibilityLabel,
  buttonBorderShape,
  buttonStyle,
  frame,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { taskTagSwatch } from "@kompose/api/routers/tag/colors";
import type { Task } from "@kompose/api/routers/task/contract";
import { slotTasks } from "@kompose/state/slot-tasks";
import { formatDuration } from "@kompose/state/temporal-utils";
import { Stack } from "expo-router/stack";
import { atom, useAtomValue } from "jotai";
import Inbox from "lucide-react-native/icons/inbox";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  FadeOut,
  Keyframe,
  useReducedMotion,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Temporal } from "temporal-polyfill";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useBack } from "@/hooks/use-back";
import { useColor } from "@/hooks/use-color";
import { EASE_OUT, EASE_OUT_CSS } from "@/lib/easing";
import { TAB_SCROLL_EDGE_EFFECTS } from "@/lib/stack-options";
import { dueDetail, formatShortDate, spokenDuration } from "@/lib/time-format";
import { carriedBarFrame } from "./all-day-bars";
import type { BlockChange } from "./block-drag";
import {
  LiftedCard,
  taskCardStyle,
  useCalendarTextScale,
  useEventSurface,
} from "./calendar-blocks";
import type { Carry } from "./carry";
import { carriedAtom, useCarryGesture } from "./carry";
import { blockAreaWidth, blockHeight, createGutterPt } from "./day-column";
import { RoundButton } from "./round-button";
import { useBesideTabBar } from "./today-button";

/** A chip's width: two lines of a title of three or four short words. */
const CHIP_WIDTH_PT = 136;
/**
 * The chips built as the tray opens, a few screens' worth: building every
 * task's held the tray 1.2 s with 540 tasks. More come as the end nears.
 */
const FIRST_CHIPS = 12;
const MORE_CHIPS = 30;
/** The tray's gap to the tab bar under it, and to the screen's sides. */
const TRAY_MARGIN_PT = 8;
export const MAX_TRAY_TEXT_SCALE = 1.3;
/** While a chip's task is over the hours, the chip is its faint place. */
const CARRIED_AWAY_OPACITY = 0.35;
/** The tray while an event is carried, which it doesn't take. */
const EVENT_OVER_OPACITY = 0.5;
/** The closed tray's button grows this much while a task is over it. */
const BUTTON_OVER_SCALE = 1.2;

const ENTERING = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 12 }] },
  100: { easing: EASE_OUT, opacity: 1, transform: [{ translateY: 0 }] },
}).duration(180);
const EXITING = FadeOut.duration(120);

/** Changes only as the finger crosses the tray's edge, not on each step. */
export const carriedOverTrayAtom = atom((get) => {
  const carried = get(carriedAtom);
  return carried === null || carried.change.tray === true;
});

/** In its place for a task that isn't carried. */
const notCarriedAtom = atom(false);

/**
 * While something of the grid is carried: a task the tray would take, one
 * "over" it, which a drop unschedules, or an event or block, which it
 * doesn't take.
 */
export const trayDropAtom = atom((get) => {
  const carried = get(carriedAtom);
  if (!carried || carried.dropped || carried.fromTray) {
    return null;
  }
  if ("source" in carried.what || carried.what.block) {
    return "event";
  }
  return carried.change.tray ? "over" : "task";
});

const BUTTON_DROP_SYMBOLS = {
  over: "tray.and.arrow.down.fill",
  task: "tray.and.arrow.down",
} as const;

export const DROP_HINTS = {
  event: "Only a task can be unscheduled",
  over: "Let go to unschedule it",
  task: "Drop a task here to unschedule it",
} as const;

function chipDate(
  task: Task,
  today: Temporal.PlainDate
): { isLate: boolean; label: string } | null {
  if (task.dueDate) {
    return dueDetail(task.dueDate, today);
  }
  return task.startDate
    ? { isLate: false, label: formatShortDate(task.startDate) }
    : null;
}

/** What a task carried out of the tray needs of the calendar's grid. */
export interface TrayGrid {
  /** Days in view, which sets a block's room in its day. */
  count: number;
  dayWidth: number;
  /**
   * The first day in view, which the drag counts its days from. Read when a
   * task is taken, so the rows aren't drawn again each time the page turns.
   */
  firstDay: () => Temporal.PlainDate;
  hourHeight: number;
  /** A drop on the grid: `item` with its day, the first in view when taken. */
  onDrop: (
    item: { date: Temporal.PlainDate; task: Task },
    change: BlockChange,
    putBack: () => void
  ) => void;
  onHold: () => void;
  /** The finger let go, before `onDrop`, which a drop back on the tray skips. */
  onLetGo: () => void;
}

/**
 * A task carried from the tray, from the first day in view as it is taken.
 * Outside the component: the React Compiler can't compile a getter.
 */
function trayCarry(
  firstDay: () => Temporal.PlainDate,
  minutes: number,
  carry: Omit<Carry, "from" | "fromTray">
): Carry {
  return {
    ...carry,
    get from() {
      return { day: firstDay(), length: minutes };
    },
    fromTray: true,
  };
}

/** A tray's chip, or a row of the workspace's sidebar, the tray there. */
export function TrayCarry({
  children,
  className,
  grid: { count, dayWidth, firstDay, hourHeight, onDrop, onHold, onLetGo },
  enabled = true,
  onMenu,
  task,
  width,
}: {
  children: ReactNode;
  /** The lifted card's; see `LiftedCard`. */
  className?: string;
  enabled?: boolean;
  grid: TrayGrid;
  /** A sidebar row held without a grid, or put back where it was taken. */
  onMenu?: () => void;
  task: Task;
  width?: number;
}) {
  const scale = useCalendarTextScale();
  const minutes = task.durationMinutes;
  const gutter = createGutterPt(count);
  // Its block over the hours, as a block of a day is drawn.
  const hours = {
    height: blockHeight(minutes, hourHeight),
    width: blockAreaWidth(dayWidth, gutter),
  };
  const row = carriedBarFrame(dayWidth, gutter, scale);
  // The page turns under a drag, so the drop counts from the day in view
  // when the task was taken.
  const takenOn = useRef(firstDay());
  const { carried, pan } = useCarryGesture({
    carry: enabled
      ? trayCarry(firstDay, minutes, { hours, id: task.id, what: { task } })
      : undefined,
    onEnd: (change, putBack) => {
      onLetGo();
      if (!change) {
        onMenu?.();
        return;
      }
      // Dropped on the day it has already, with no time, it is as it was.
      if (
        change.allDay &&
        !task.startTime &&
        task.startDate?.equals(takenOn.current.add({ days: change.days }))
      ) {
        putBack();
        return;
      }
      onDrop({ date: takenOn.current, task }, change, putBack);
    },
    onHold: () => {
      takenOn.current = firstDay();
      onHold();
    },
    onMenu,
    take: () => {
      "worklet";
      return {
        block: {
          endMinutes: minutes,
          fromRow: true,
          fromTray: true,
          height: hours.height,
          hours: { ...hours, left: 0 },
          minHeight: 0,
          row,
          rowDay: 0,
          startMinutes: 0,
        },
      };
    },
  });
  // Only the task carried follows the tray's edge, so a long list isn't
  // drawn again each time something crosses it.
  const overTray = useAtomValue(carried ? carriedOverTrayAtom : notCarriedAtom);
  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={{
          opacity: carried && !overTray ? CARRIED_AWAY_OPACITY : 1,
          transitionDuration: 120,
          transitionProperty: "opacity",
          width,
        }}
      >
        <LiftedCard className={className} lifted={carried && overTray}>
          {children}
        </LiftedCard>
      </Animated.View>
    </GestureDetector>
  );
}

function TrayChip({
  grid,
  onOpen,
  task,
  today,
}: {
  grid: TrayGrid;
  onOpen: (task: Task) => void;
  task: Task;
  today: Temporal.PlainDate;
}) {
  const color = taskTagSwatch(task.tags);
  const surface = useEventSurface(color);
  const date = chipDate(task, today);
  return (
    <TrayCarry grid={grid} task={task} width={CHIP_WIDTH_PT}>
      <Pressable
        accessibilityHint="Opens the task"
        accessibilityLabel={[
          task.title,
          spokenDuration(task.durationMinutes),
          date?.label,
        ]
          .filter(Boolean)
          .join(", ")}
        accessibilityRole="button"
        className={`h-full gap-0.5 rounded-[5px] border px-2 py-1.5 active:opacity-80 ${color ? "" : "border-foreground/20 bg-card"}`}
        onPress={() => onOpen(task)}
        style={taskCardStyle(color, surface)}
      >
        <Text
          className="font-sans-medium text-foreground text-[13px] leading-[17px]"
          maxFontSizeMultiplier={MAX_TRAY_TEXT_SCALE}
          numberOfLines={2}
        >
          {task.title}
        </Text>
        <View className="mt-auto flex-row">
          <Text
            className="text-muted-foreground text-[11px] leading-[14px]"
            maxFontSizeMultiplier={MAX_TRAY_TEXT_SCALE}
          >
            {formatDuration(task.durationMinutes)}
          </Text>
          {date ? (
            <Text
              className={`shrink text-[11px] leading-[14px] ${date.isLate ? "text-destructive dark:text-red-400" : "text-muted-foreground"}`}
              maxFontSizeMultiplier={MAX_TRAY_TEXT_SCALE}
              numberOfLines={1}
            >
              {` · ${date.label}`}
            </Text>
          ) : null}
        </View>
      </Pressable>
    </TrayCarry>
  );
}

/** Sets `height` to the room it covers over the tab bar, where a drag doesn't drop. */
function TrayCard({
  dragging,
  grid,
  hasFailed,
  height,
  onOpen,
  tasks,
  today,
}: {
  /** Something is being dragged, so the row holds still. */
  dragging: boolean;
  grid: TrayGrid;
  /** The tasks couldn't load, so having none says nothing. */
  hasFailed: boolean;
  height: SharedValue<number>;
  onOpen: (task: Task) => void;
  tasks: Task[];
  today: Temporal.PlainDate;
}) {
  const { bottom: tabBarHeight } = useSafeAreaInsets();
  const button = useBesideTabBar();
  // Over the tray's button too, where that isn't beside the tab bar.
  const bottom =
    Math.max(tabBarHeight, button.bottom + button.size) + TRAY_MARGIN_PT;
  const drop = useAtomValue(trayDropAtom);
  useEffect(() => () => height.set(0), [height]);
  const [drawnChips, setDrawnChips] = useState(FIRST_CHIPS);
  const idleHint = tasks.length > 0 ? "Hold and drag to a day or time" : null;
  const hint = drop ? DROP_HINTS[drop] : idleHint;
  return (
    <Animated.View
      className="border-border bg-card absolute overflow-hidden rounded-[18px] border shadow-lg shadow-black/20"
      entering={ENTERING}
      exiting={EXITING}
      onLayout={({ nativeEvent: { layout } }) =>
        height.set(layout.height + bottom - tabBarHeight)
      }
      style={{
        bottom,
        left: TRAY_MARGIN_PT,
        right: TRAY_MARGIN_PT,
      }}
    >
      <View className="flex-row items-baseline gap-2 px-3 pt-2.5 pb-1.5">
        <Text
          accessibilityRole="header"
          className="font-sans-medium text-[13px]"
          maxFontSizeMultiplier={MAX_TRAY_TEXT_SCALE}
        >
          No time set
          {tasks.length > 0 ? (
            <Text className="text-muted-foreground text-[13px]">{`  ${tasks.length}`}</Text>
          ) : null}
        </Text>
        {hint ? (
          <Text
            className={`flex-1 text-right text-[12px] ${drop === "over" ? "font-sans-medium text-foreground" : "text-muted-foreground"}`}
            maxFontSizeMultiplier={MAX_TRAY_TEXT_SCALE}
            numberOfLines={1}
          >
            {hint}
          </Text>
        ) : null}
      </View>
      {tasks.length > 0 ? (
        <ScrollView
          contentContainerClassName="gap-2 px-3 pb-3"
          horizontal
          onScroll={({ nativeEvent: scrolled }) => {
            const view = scrolled.layoutMeasurement.width;
            const toEnd =
              scrolled.contentSize.width - scrolled.contentOffset.x - view;
            if (toEnd < view && drawnChips < tasks.length) {
              setDrawnChips(drawnChips + MORE_CHIPS);
            }
          }}
          scrollEnabled={!dragging}
          scrollEventThrottle={100}
          showsHorizontalScrollIndicator={false}
          // An event can't go in it, so its tasks stand back.
          style={{ opacity: drop === "event" ? EVENT_OVER_OPACITY : 1 }}
        >
          {tasks.slice(0, drawnChips).map((task) => (
            <TrayChip
              grid={grid}
              // A new day draws a new chip, which ends the carry of the
              // old one: given a day and no time, the task stays here.
              key={`${task.id} ${task.startDate}`}
              onOpen={onOpen}
              task={task}
              today={today}
            />
          ))}
        </ScrollView>
      ) : (
        <Text
          className="text-muted-foreground px-3 pb-3 text-[13px]"
          maxFontSizeMultiplier={MAX_TRAY_TEXT_SCALE}
        >
          {hasFailed
            ? "Couldn't load your tasks."
            : "Every task still to do has a time."}
        </Text>
      )}
      {/* A task over it: a drop here takes its day and time away. */}
      <View
        className="border-foreground absolute inset-0 rounded-[18px] border-2"
        pointerEvents="none"
        style={{ opacity: drop === "over" ? 1 : 0 }}
      />
    </Animated.View>
  );
}

function TrayButton({
  isOpen,
  onPress,
}: {
  isOpen: boolean;
  onPress: () => void;
}) {
  const { bottom, side, size } = useBesideTabBar();
  const foreground = useColor("foreground");
  const reducedMotion = useReducedMotion();
  const drop = useAtomValue(trayDropAtom);
  const isOver = drop === "over" && !isOpen;
  const idleSymbol = isOpen ? "tray.fill" : "tray";
  const symbol =
    drop === "task" || drop === "over" ? BUTTON_DROP_SYMBOLS[drop] : idleSymbol;
  if (Platform.OS === "android") {
    return (
      <RoundButton
        label={isOpen ? "Hide tasks with no time" : "Tasks with no time"}
        onPress={onPress}
        size={size}
        style={{ bottom, left: side }}
      >
        <Icon as={Inbox} size={20} strokeWidth={isOpen || isOver ? 2.5 : 2} />
      </RoundButton>
    );
  }
  return (
    <Animated.View
      className="absolute"
      style={{
        bottom,
        left: side,
        transform: [
          { scale: isOver && !reducedMotion ? BUTTON_OVER_SCALE : 1 },
        ],
        transitionDuration: 150,
        transitionProperty: "transform",
        transitionTimingFunction: EASE_OUT_CSS,
      }}
    >
      <Host matchContents>
        <Button
          modifiers={[
            buttonStyle("glass"),
            buttonBorderShape("circle"),
            tint(foreground),
            accessibilityLabel(
              isOpen ? "Hide tasks with no time" : "Tasks with no time"
            ),
            accessibilityHint("Lists the tasks still to do that have no time"),
          ]}
          onPress={onPress}
        >
          <Image
            color={foreground}
            modifiers={[frame({ height: size - 14, width: size - 14 })]}
            size={18}
            systemName={symbol}
          />
        </Button>
      </Host>
    </Animated.View>
  );
}

export function TaskTray({
  isShown,
  tasks,
  today,
  ...props
}: Omit<Parameters<typeof TrayCard>[0], "tasks"> & {
  /** Off in the views that have no grid; it stays open for when it is back. */
  isShown: boolean;
  /** Every task loaded. */
  tasks: Task[] | undefined;
}) {
  const [isOpen, setOpen] = useState(false);
  useBack(isShown && isOpen, () => setOpen(false));
  let card: ReactNode = null;
  if (isShown && isOpen) {
    const { due, inbox, later } = slotTasks(tasks ?? [], today);
    card = (
      <TrayCard {...props} tasks={[...due, ...inbox, ...later]} today={today} />
    );
  }
  return (
    <>
      {/* The tab bar's soft edge would blur the tray's dates and durations. */}
      <Stack.Screen
        options={{
          scrollEdgeEffects: {
            ...TAB_SCROLL_EDGE_EFFECTS,
            bottom:
              isShown && isOpen ? "hidden" : TAB_SCROLL_EDGE_EFFECTS.bottom,
          },
        }}
      />
      {isShown ? (
        <TrayButton isOpen={isOpen} onPress={() => setOpen((open) => !open)} />
      ) : null}
      {card}
    </>
  );
}
