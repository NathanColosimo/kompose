import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import {
  formatDuration,
  formatScheduledAt,
} from "@kompose/state/temporal-utils";
import * as Haptics from "expo-haptics";
import { Link } from "expo-router";
import type { LucideIcon } from "lucide-react-native";
import {
  CalendarClock,
  CalendarDays,
  Check,
  Clock,
  ListChecks,
  Repeat,
  Sun,
  Sunrise,
  Trash2,
  Undo2,
} from "lucide-react-native";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Temporal } from "temporal-polyfill";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { checklistProgress } from "@/components/tasks/checklist";
import { matchedNotes } from "@/components/tasks/task-search";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { MatchText } from "@/components/ui/match-text";
import { Text } from "@/components/ui/text";
import { HOVER, useIsInSidebar, useSurface } from "@/lib/layout";
import { formatShortDate, spokenDuration } from "@/lib/time-format";
import { cn } from "@/lib/utils";

/** What a row can do to its task, from a swipe or its long-press menu. */
export interface TaskRowActions {
  onDelete: (task: TaskSelectDecoded) => void;
  /** Moves the task to a day, or to the inbox with `null`. */
  onMoveTo: (
    task: TaskSelectDecoded,
    startDate: Temporal.PlainDate | null
  ) => void;
  /** Starts selecting tasks with this one, or changes whether it is one. */
  onSelect: (task: TaskSelectDecoded) => void;
  onToggleDone: (task: TaskSelectDecoded) => void;
}

const SWIPE_ACTION_WIDTH = 72;

/**
 * A row's measures. In the workspace's sidebar it is drawn at the web's
 * size, nearer the calendar's beside it, so more of the list is in view.
 * `inset` is where the text starts: 16pt margin, the circle, 12pt gap;
 * `circleTop` centres the circle on the title's first line.
 */
const ROW_SIZES = {
  list: {
    circle: 26,
    circleTop: 8,
    detail: "text-[13px]",
    icon: 13,
    inset: 54,
    padding: "py-3",
    title: "text-[17px] leading-[22px]",
  },
  sidebar: {
    circle: 22,
    circleTop: 5,
    detail: "text-[12px]",
    icon: 12,
    inset: 50,
    padding: "py-2.5",
    title: "text-[15px] leading-[20px]",
  },
} as const;

function useRowSize() {
  return ROW_SIZES[useIsInSidebar() ? "sidebar" : "list"];
}

/** On the JS thread: the swipe that calls it is followed on the UI thread. */
function tapArmed() {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
}

/**
 * One round button behind a swiped row, with its label under it. It grows
 * in as the row uncovers it: `shownFrom` and `shownBy` are how far the row's
 * side has opened (0 to 1) when it starts to show and when it is whole.
 * `arms` marks an action that letting go runs: when the row has opened far
 * enough for that, there is a firmer tap than a button's, as in Mail.
 * Hidden from VoiceOver, which reaches the same actions through the row's
 * long-press menu.
 */
function SwipeAction({
  arms = false,
  className,
  icon,
  label,
  onPress,
  opened,
  shownBy,
  shownFrom,
  tint,
}: {
  arms?: boolean;
  className: string;
  icon: LucideIcon;
  label: string;
  onPress?: () => void;
  opened: SharedValue<number>;
  shownBy: number;
  shownFrom: number;
  tint: string;
}) {
  const style = useAnimatedStyle(() => {
    const shown = interpolate(
      opened.get(),
      [shownFrom, shownBy],
      [0, 1],
      Extrapolation.CLAMP
    );
    return { opacity: shown, transform: [{ scale: 0.8 + 0.2 * shown }] };
  });
  useAnimatedReaction(
    () => arms && opened.get() >= 1,
    (isArmed, wasArmed) => {
      if (isArmed && wasArmed === false) {
        scheduleOnRN(tapArmed);
      }
    }
  );
  return (
    <Pressable
      accessibilityElementsHidden
      accessible={false}
      className="justify-center active:opacity-70"
      onPress={onPress}
      style={{ width: SWIPE_ACTION_WIDTH }}
    >
      <Animated.View className="items-center gap-0.5" style={style}>
        <View
          className={cn(
            "size-9 items-center justify-center rounded-full",
            className
          )}
        >
          <Icon as={icon} className={tint} size={18} />
        </View>
        <Text
          className="text-muted-foreground text-xs"
          maxFontSizeMultiplier={1.2}
          numberOfLines={1}
        >
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function Detail({
  children,
  danger = false,
  icon,
  label,
}: {
  children: string;
  danger?: boolean;
  icon: LucideIcon;
  label?: string;
}) {
  const tint = danger ? "text-destructive" : "text-muted-foreground";
  const size = useRowSize();
  return (
    <View className="flex-row items-center gap-1">
      <Icon as={icon} className={tint} size={size.icon} />
      <Text accessibilityLabel={label} className={cn(size.detail, tint)}>
        {children}
      </Text>
    </View>
  );
}

/** A row's second line: how long, when, when due, its checklist, its tags. */
function TaskDetails({
  isPastDue,
  scheduled,
  search,
  tags,
  task,
  today,
}: {
  isPastDue: boolean;
  /** When the task starts, if it has a day and a time. */
  scheduled: Temporal.ZonedDateTime | null;
  search: string;
  /** The task's tags, without the one its list is for. */
  tags: TaskSelectDecoded["tags"];
  task: TaskSelectDecoded;
  today: Temporal.PlainDate;
}) {
  const checklist = checklistProgress(task.description);
  const size = useRowSize();
  return (
    <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
      <Detail icon={Clock} label={spokenDuration(task.durationMinutes)}>
        {formatDuration(task.durationMinutes)}
      </Detail>
      {scheduled ? (
        <Detail icon={CalendarClock}>
          {formatScheduledAt(scheduled, today)}
        </Detail>
      ) : null}
      {task.dueDate ? (
        <Detail danger={isPastDue} icon={CalendarDays}>
          {`Due ${formatShortDate(task.dueDate)}`}
        </Detail>
      ) : null}
      {checklist ? (
        <Detail
          icon={ListChecks}
          label={`${checklist.done} of ${checklist.total} checklist items done`}
        >
          {`${checklist.done}/${checklist.total}`}
        </Detail>
      ) : null}
      {task.seriesMasterId ? (
        <Icon
          accessibilityLabel="Repeats"
          as={Repeat}
          className="text-muted-foreground"
          size={13}
        />
      ) : null}
      {tags.map((tag) => (
        <View className="max-w-full flex-row items-center gap-1" key={tag.id}>
          <TagGlyph
            className="text-muted-foreground"
            size={size.icon}
            tag={tag}
          />
          <Text
            className={cn("text-muted-foreground shrink", size.detail)}
            numberOfLines={1}
          >
            <MatchText search={search} text={tag.name} />
          </Text>
        </View>
      ))}
    </View>
  );
}

/**
 * In a search's results, the line of a task's notes the search matched,
 * when its title doesn't say why it was found.
 */
function MatchedNotes({
  search,
  task,
}: {
  search: string;
  task: TaskSelectDecoded;
}) {
  if (!search || matchedNotes(task.title, search)) {
    return null;
  }
  const notes = matchedNotes(task.description, search);
  return notes ? (
    <Text className="text-muted-foreground text-[13px]" numberOfLines={1}>
      <MatchText search={search} text={notes} />
    </Text>
  ) : null;
}

/**
 * Whether a row's circle shows done. A tap draws the check at once, from
 * this row alone; the list's own update follows as a transition, and once
 * it lands (or the write fails and it doesn't) the row shows what the list
 * says again.
 */
function useTappedDone(isDone: boolean) {
  const [tapped, setTapped] = React.useState<{
    checked: boolean;
    from: boolean;
  } | null>(null);
  if (tapped && tapped.from !== isDone) {
    setTapped(null);
  }
  const looksDone = tapped?.checked ?? isDone;
  return {
    looksDone,
    tap: () => setTapped({ checked: !looksDone, from: isDone }),
  };
}

/**
 * A task in a list. Tap opens it, the circle marks it done, a swipe right
 * does the same, a swipe left offers a day and Delete, and a long press
 * opens the full menu. While tasks are being selected the row does one
 * thing: a tap anywhere on it selects it or lets it go.
 *
 * Memoized: a list tells its rows whether it is on screen each time a chip
 * is tapped, and no row's own props change then.
 */
export const TaskRow = React.memo(function TaskRowInner({
  actions,
  canMoveDown = false,
  canMoveUp = false,
  completing,
  hiddenTagId,
  onMoveBy,
  onShowButtons,
  search,
  selected,
  task,
  timeZone,
  today,
}: {
  actions: TaskRowActions;
  /** In a list in hand order, whether VoiceOver can move it down a place. */
  canMoveDown?: boolean;
  canMoveUp?: boolean;
  /** Just marked done: it shows as done before the write that makes it so. */
  completing: boolean;
  /** In a tag's own list, rows don't repeat that tag. */
  hiddenTagId: string | null;
  /** Moves it a place up or down, for VoiceOver's "Move up" and "Move down". */
  onMoveBy?: (id: string, by: -1 | 1) => void;
  /** Called when a swipe left has uncovered this row's buttons. */
  onShowButtons: (row: SwipeableMethods) => void;
  /** What is being searched for, tinted where the row has it. Or "". */
  search: string;
  /** While tasks are being selected, whether this is one. Otherwise null. */
  selected: boolean | null;
  task: TaskSelectDecoded;
  timeZone: string;
  today: Temporal.PlainDate;
}) {
  const surface = useSurface().className;
  const size = useRowSize();
  const swipeable = React.useRef<SwipeableMethods>(null);
  const tags = task.tags.filter((tag) => tag.id !== hiddenTagId);
  const scheduled =
    task.startDate && task.startTime
      ? task.startDate.toZonedDateTime({
          plainTime: task.startTime,
          timeZone,
        })
      : null;
  const isDone = completing || task.status === "done";
  const { looksDone, tap } = useTappedDone(isDone);
  const isPastDue =
    !isDone &&
    task.dueDate !== null &&
    Temporal.PlainDate.compare(task.dueDate, today) < 0;

  // A repeating task's day belongs to its series, so it moves from the
  // editor, where the change can be scoped.
  const canMove = !(isDone || task.seriesMasterId);
  const tomorrow = today.add({ days: 1 });
  const isToday = task.startDate?.equals(today) ?? false;
  const isTomorrow = task.startDate?.equals(tomorrow) ?? false;
  const quickDay = isToday
    ? { date: tomorrow, icon: Sunrise, label: "Tomorrow" }
    : { date: today, icon: Sun, label: "Today" };

  function run(action: () => void) {
    swipeable.current?.close();
    action();
  }

  /** From the circle or the menu. A swipe has given its own tap by then. */
  function toggleDone() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    tap();
    React.startTransition(() => actions.onToggleDone(task));
  }

  return (
    <ReanimatedSwipeable
      enabled={selected === null}
      leftThreshold={SWIPE_ACTION_WIDTH}
      onSwipeableWillOpen={(direction) => {
        // Swiping right is the whole action: there is nothing to tap.
        if (direction === "right") {
          run(() => actions.onToggleDone(task));
        } else if (swipeable.current) {
          onShowButtons(swipeable.current);
        }
      }}
      overshootFriction={8}
      ref={swipeable}
      renderLeftActions={(opened) => (
        // Whole at the point where letting go marks the task.
        <SwipeAction
          arms
          className="bg-foreground"
          icon={isDone ? Undo2 : Check}
          label={isDone ? "Not done" : "Done"}
          opened={opened}
          shownBy={1}
          shownFrom={0.2}
          tint="text-background"
        />
      )}
      renderRightActions={(opened) => (
        <View className="flex-row">
          {canMove ? (
            <SwipeAction
              // Filled like Done on the other side: a pale circle beside
              // Delete's red read as a button that was off.
              className="bg-foreground"
              icon={quickDay.icon}
              label={quickDay.label}
              onPress={() => run(() => actions.onMoveTo(task, quickDay.date))}
              opened={opened}
              shownBy={0.9}
              shownFrom={0.45}
              tint="text-background"
            />
          ) : null}
          <SwipeAction
            className="bg-destructive"
            icon={Trash2}
            label="Delete"
            onPress={() => run(() => actions.onDelete(task))}
            opened={opened}
            shownBy={canMove ? 0.45 : 0.9}
            shownFrom={0.05}
            tint="text-white"
          />
        </View>
      )}
      rightThreshold={SWIPE_ACTION_WIDTH * 0.6}
    >
      <View className={selected ? "bg-secondary" : surface}>
        <Link asChild href={`/task/${task.id}`}>
          <Link.Trigger>
            <Pressable
              accessibilityActions={[
                ...(canMoveUp ? [{ label: "Move up", name: "moveUp" }] : []),
                ...(canMoveDown
                  ? [{ label: "Move down", name: "moveDown" }]
                  : []),
              ]}
              accessibilityElementsHidden={selected !== null}
              accessibilityRole="button"
              className={cn("gap-1 pr-4 active:opacity-60", size.padding)}
              onAccessibilityAction={({ nativeEvent }) => {
                if (nativeEvent.actionName === "moveUp") {
                  onMoveBy?.(task.id, -1);
                }
                if (nativeEvent.actionName === "moveDown") {
                  onMoveBy?.(task.id, 1);
                }
              }}
              style={{ ...HOVER, paddingLeft: size.inset }}
            >
              <Text
                className={cn(
                  size.title,
                  looksDone && "text-muted-foreground line-through"
                )}
                numberOfLines={2}
              >
                <MatchText isTitle search={search} text={task.title} />
              </Text>
              <MatchedNotes search={search} task={task} />
              <TaskDetails
                isPastDue={isPastDue}
                scheduled={scheduled}
                search={search}
                tags={tags}
                task={task}
                today={today}
              />
            </Pressable>
          </Link.Trigger>
          <Link.Menu>
            <Link.MenuAction
              icon={isDone ? "arrow.uturn.backward.circle" : "checkmark.circle"}
              onPress={toggleDone}
            >
              {isDone ? "Mark as not done" : "Mark as done"}
            </Link.MenuAction>
            <Link.Menu inline>
              <Link.MenuAction
                hidden={!canMove || isToday}
                icon="sun.max"
                onPress={() => actions.onMoveTo(task, today)}
              >
                Do today
              </Link.MenuAction>
              <Link.MenuAction
                hidden={!canMove || isTomorrow}
                icon="sunrise"
                onPress={() => actions.onMoveTo(task, tomorrow)}
              >
                Do tomorrow
              </Link.MenuAction>
              <Link.MenuAction
                hidden={!canMove || task.startDate === null}
                icon="tray"
                onPress={() => actions.onMoveTo(task, null)}
              >
                Move to Inbox
              </Link.MenuAction>
            </Link.Menu>
            <Link.MenuAction
              icon="checklist"
              onPress={() => actions.onSelect(task)}
            >
              Select
            </Link.MenuAction>
            <Link.MenuAction
              destructive
              icon="trash"
              onPress={() => actions.onDelete(task)}
            >
              Delete
            </Link.MenuAction>
          </Link.Menu>
        </Link>
        {/* Over the row, not inside it, so the row and the circle are each
            one thing to VoiceOver. The row's left padding is its space. */}
        <Checkbox
          accessibilityElementsHidden={selected !== null}
          accessibilityLabel={`Done: ${task.title}`}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: looksDone }}
          // While selecting, the circle is the selection mark.
          checked={selected ?? looksDone}
          // 26 by 34pt. The slop makes the target 44pt.
          hitSlop={{ bottom: 5, left: 16, right: 12, top: 5 }}
          onCheckedChange={toggleDone}
          size={size.circle}
          style={{ left: 16, position: "absolute", top: size.circleTop }}
        />
        <View
          className="bg-border"
          style={{ height: StyleSheet.hairlineWidth, marginLeft: size.inset }}
        />
        {selected === null ? null : (
          // Over the whole row, so its link, its menu and its circle are
          // out of reach until selecting ends.
          <Pressable
            accessibilityLabel={task.title}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className="absolute inset-0"
            onPress={() => actions.onSelect(task)}
          />
        )}
      </View>
    </ReanimatedSwipeable>
  );
});
