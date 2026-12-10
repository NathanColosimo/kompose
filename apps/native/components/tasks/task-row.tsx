import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import {
  formatDuration,
  formatScheduledAt,
} from "@kompose/state/temporal-utils";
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
  FadeOut,
  interpolate,
  LinearTransition,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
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
import { useHeldPress } from "@/hooks/use-held-press";
import { impactHaptic } from "@/lib/haptics";
import { HOVER, useSurfaceClass, useWorkspaceRole } from "@/lib/layout";
import { endPagePress, prefetchPage } from "@/lib/page-prefetch";
import { formatShortDate, spokenDuration } from "@/lib/time-format";
import { cn } from "@/lib/utils";
import type { BlockMenuHandle, BlockMenuItem } from "@/modules/key-commands";
import { BlockMenu } from "@/modules/key-commands";

export interface TaskRowActions {
  onDelete: (task: TaskSelectDecoded) => void;
  /** Moves the task to a day, or to the inbox with `null`. */
  onMoveTo: (
    task: TaskSelectDecoded,
    startDate: Temporal.PlainDate | null
  ) => void;
  /** A list with no select mode leaves it out, and the menu has no Select. */
  onSelect?: (task: TaskSelectDecoded) => void;
  onToggleDone: (task: TaskSelectDecoded) => void;
}

const ROW_MOVE_MS = 180;
export const ROW_MOVES = LinearTransition.duration(ROW_MOVE_MS);
export const ROW_LEAVES = FadeOut.duration(ROW_MOVE_MS);

/** An item of a row's or a block's menu, and what picking it does. */
export type MenuAction = BlockMenuItem & {
  icon: React.ComponentProps<typeof Link.MenuAction>["icon"];
  run: () => void;
};

/** A task's Mark as done, or as not done, in a row's or a block's menu. */
export function doneAction(isDone: boolean, run: () => void): MenuAction {
  return {
    icon: isDone ? "arrow.uturn.backward.circle" : "checkmark.circle",
    id: "done",
    run,
    title: isDone ? "Mark as not done" : "Mark as done",
  };
}

/**
 * A row's menu in the workspace's sidebar, where a hold carries the row
 * before iOS's long-press menu can open: `SidebarCarry` opens it from code
 * when the row is let go where it was, and a secondary click opens it.
 */
export const RowMenuContext =
  React.createContext<React.RefObject<BlockMenuHandle | null> | null>(null);

/** One of a row's menu's items, as the phone's long-press menu lists it. */
function linkAction(item: MenuAction) {
  return (
    <Link.MenuAction
      destructive={item.destructive}
      icon={item.icon}
      key={item.id}
      onPress={item.run}
    >
      {item.title}
    </Link.MenuAction>
  );
}

/**
 * A row's menu after its Mark as done: the moves to a day, which the
 * phone's menu groups, then Select and Delete.
 */
function rowMenu(
  task: TaskSelectDecoded,
  actions: TaskRowActions,
  canMove: boolean,
  today: Temporal.PlainDate
) {
  const tomorrow = today.add({ days: 1 });
  const days: MenuAction[] = [];
  const move = (
    id: string,
    title: string,
    icon: MenuAction["icon"],
    day: Temporal.PlainDate | null
  ) => days.push({ icon, id, run: () => actions.onMoveTo(task, day), title });
  if (canMove && !task.startDate?.equals(today)) {
    move("today", "Do today", "sun.max", today);
  }
  if (canMove && !task.startDate?.equals(tomorrow)) {
    move("tomorrow", "Do tomorrow", "sunrise", tomorrow);
  }
  if (canMove && task.startDate !== null) {
    move("inbox", "Move to Inbox", "tray", null);
  }
  const rest: MenuAction[] = [];
  const { onSelect } = actions;
  if (onSelect) {
    rest.push({
      icon: "checklist",
      id: "select",
      run: () => onSelect(task),
      title: "Select",
    });
  }
  rest.push({
    destructive: true,
    icon: "trash",
    id: "delete",
    run: () => actions.onDelete(task),
    title: "Delete",
  });
  return { days, rest };
}

const SWIPE_ACTION_WIDTH = 72;
const SWIPE_CIRCLE = 36;
/**
 * How far across the row a swipe to the right goes before letting go ticks
 * the task. The swipeable opens a side as wide as the row from half of it.
 */
const TICK_SWIPE = 0.5;
// T3 Code's.
const SWIPE_SPRING = { damping: 26, mass: 0.7, stiffness: 330 };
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
  return ROW_SIZES[useWorkspaceRole() === "sidebar" ? "sidebar" : "list"];
}

/** How a swipe action comes in: `shown` goes 0 to 1, `from` is its side. */
function actionEntry(shown: number, from: -1 | 1) {
  "worklet";
  return {
    opacity: shown,
    transform: [
      { translateX: from * 22 * (1 - shown) },
      { scale: 0.8 + 0.2 * shown },
    ],
  };
}

function ActionLabel({ children }: { children: string }) {
  return (
    <Text
      className="text-muted-foreground text-xs"
      maxFontSizeMultiplier={1.2}
      numberOfLines={1}
    >
      {children}
    </Text>
  );
}

/**
 * `shownFrom` and `shownBy`: how far the row's side has opened (0 to 1) when
 * the button starts to show and when it is whole.
 */
function SwipeAction({
  className,
  icon,
  label,
  onPress,
  opened,
  shownBy,
  shownFrom,
  tint,
}: {
  className: string;
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  opened: SharedValue<number>;
  shownBy: number;
  shownFrom: number;
  tint: string;
}) {
  const style = useAnimatedStyle(() =>
    actionEntry(
      interpolate(
        opened.get(),
        [shownFrom, shownBy],
        [0, 1],
        Extrapolation.CLAMP
      ),
      1
    )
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
        <ActionLabel>{label}</ActionLabel>
      </Animated.View>
    </Pressable>
  );
}

/**
 * What a swipe to the right uncovers, as wide as the row: a circle that
 * stretches after the row, and whose icon jumps to its far end once letting
 * go ticks the task. There is nothing to tap. `moved` is how far the row has
 * gone, in points; `opened` is that as a share of the row.
 */
function TickSwipe({
  icon,
  label,
  moved,
  opened,
}: {
  icon: LucideIcon;
  label: string;
  moved: SharedValue<number>;
  opened: SharedValue<number>;
}) {
  const stretch = useDerivedValue(() =>
    Math.max(moved.get() - SWIPE_ACTION_WIDTH, 0)
  );
  const entry = useAnimatedStyle(() =>
    actionEntry(
      interpolate(
        moved.get(),
        [SWIPE_ACTION_WIDTH * 0.2, SWIPE_ACTION_WIDTH],
        [0, 1],
        Extrapolation.CLAMP
      ),
      -1
    )
  );
  const pill = useAnimatedStyle(() => ({
    width: SWIPE_CIRCLE + stretch.get(),
  }));
  const iconPlace = useAnimatedStyle(() => {
    // In the middle of the pill, then at its far end.
    const along = interpolate(
      opened.get(),
      [TICK_SWIPE, TICK_SWIPE + 0.05],
      [0.5, 1],
      Extrapolation.CLAMP
    );
    return { transform: [{ translateX: stretch.get() * along }] };
  });
  const labelPlace = useAnimatedStyle(() => ({
    opacity: interpolate(
      opened.get(),
      [TICK_SWIPE - 0.06, TICK_SWIPE],
      [1, 0],
      Extrapolation.CLAMP
    ),
    transform: [{ translateX: stretch.get() / 2 }],
  }));
  useAnimatedReaction(
    () => opened.get() >= TICK_SWIPE,
    (isArmed, wasArmed) => {
      if (isArmed && wasArmed === false) {
        scheduleOnRN(impactHaptic, "Medium");
      }
    }
  );
  return (
    <View accessibilityElementsHidden className="w-full justify-center">
      <Animated.View
        className="items-center gap-0.5"
        style={[{ width: SWIPE_ACTION_WIDTH }, entry]}
      >
        <Animated.View
          className="bg-foreground h-9 self-start rounded-full"
          style={[
            { marginLeft: (SWIPE_ACTION_WIDTH - SWIPE_CIRCLE) / 2 },
            pill,
          ]}
        >
          <Animated.View
            className="size-9 items-center justify-center"
            style={iconPlace}
          >
            <Icon as={icon} className="text-background" size={18} />
          </Animated.View>
        </Animated.View>
        <Animated.View style={labelPlace}>
          <ActionLabel>{label}</ActionLabel>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

export function TaskDetail({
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

export const tagDetails = (
  tags: TaskSelectDecoded["tags"],
  search: string,
  size: { detail: string; icon: number } = ROW_SIZES.list
) =>
  tags.map((tag) => (
    <View className="max-w-full flex-row items-center gap-1" key={tag.id}>
      <TagGlyph className="text-muted-foreground" size={size.icon} tag={tag} />
      <Text
        className={cn("text-muted-foreground shrink", size.detail)}
        numberOfLines={1}
      >
        <MatchText search={search} text={tag.name} />
      </Text>
    </View>
  ));

function TaskDetails({
  isPastDue,
  scheduled,
  search,
  tags,
  task,
  today,
}: {
  isPastDue: boolean;
  scheduled: Temporal.ZonedDateTime | null;
  search: string;
  tags: TaskSelectDecoded["tags"];
  task: TaskSelectDecoded;
  today: Temporal.PlainDate;
}) {
  const checklist = checklistProgress(task.description);
  const size = useRowSize();
  return (
    <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
      <TaskDetail icon={Clock} label={spokenDuration(task.durationMinutes)}>
        {formatDuration(task.durationMinutes)}
      </TaskDetail>
      {scheduled ? (
        <TaskDetail icon={CalendarClock}>
          {formatScheduledAt(scheduled, today)}
        </TaskDetail>
      ) : null}
      {task.dueDate ? (
        <TaskDetail danger={isPastDue} icon={CalendarDays}>
          {`Due ${formatShortDate(task.dueDate)}`}
        </TaskDetail>
      ) : null}
      {checklist ? (
        <TaskDetail
          icon={ListChecks}
          label={`${checklist.done} of ${checklist.total} checklist items done`}
        >
          {`${checklist.done}/${checklist.total}`}
        </TaskDetail>
      ) : null}
      {task.seriesMasterId ? (
        <Icon
          accessibilityLabel="Repeats"
          as={Repeat}
          className="text-muted-foreground"
          size={size.icon}
        />
      ) : null}
      {tagDetails(tags, search, size)}
    </View>
  );
}

/** The notes line a search matched, when the title has no match itself. */
function MatchedNotes({
  search,
  task,
}: {
  search: string;
  task: TaskSelectDecoded;
}) {
  const size = useRowSize();
  if (!search || matchedNotes(task.title, search)) {
    return null;
  }
  const notes = matchedNotes(task.description, search);
  return notes ? (
    <Text
      className={cn("text-muted-foreground", size.detail)}
      numberOfLines={1}
    >
      <MatchText search={search} text={notes} />
    </Text>
  ) : null;
}

// The row shows the tap's answer until the list's agrees: what else a tick
// does follows in a transition (`toggleDone`).
function useTapped(listDone: boolean) {
  const [tapped, setTapped] = React.useState<boolean | null>(null);
  if (tapped !== null && tapped === listDone) {
    setTapped(null);
  }
  return [tapped ?? listDone, setTapped] as const;
}

// Memoized: each chip tap tells a list's rows whether it is on screen, and
// no row's own props change then.
export const TaskRow = React.memo(function TaskRowInner({
  actions,
  completing,
  hiddenTagId,
  onShowButtons,
  search,
  selected,
  task,
  timeZone,
  today,
}: {
  actions: TaskRowActions;
  /** Just marked done: it shows as done before the write that makes it so. */
  completing: boolean;
  /** In a tag's own list, rows don't repeat that tag. */
  hiddenTagId: string | null;
  onShowButtons: (row: SwipeableMethods) => void;
  search: string;
  /** While tasks are being selected, whether this is one. Otherwise null. */
  selected: boolean | null;
  task: TaskSelectDecoded;
  timeZone: string;
  today: Temporal.PlainDate;
}) {
  const swipeable = React.useRef<SwipeableMethods>(null);
  const tags = task.tags.filter((tag) => tag.id !== hiddenTagId);
  const scheduled =
    task.startDate && task.startTime
      ? task.startDate.toZonedDateTime({
          plainTime: task.startTime,
          timeZone,
        })
      : null;
  const [isDone, setTapped] = useTapped(completing || task.status === "done");
  const surface = useSurfaceClass();
  const size = useRowSize();
  const held = useHeldPress();
  const isPastDue =
    !isDone &&
    task.dueDate !== null &&
    Temporal.PlainDate.compare(task.dueDate, today) < 0;

  // A repeating task's day belongs to its series, so it moves from the
  // editor, where the change can be scoped.
  const canMove = !(isDone || task.seriesMasterId);
  const tomorrow = today.add({ days: 1 });
  const isToday = task.startDate?.equals(today) ?? false;
  const quickDay = isToday
    ? { date: tomorrow, icon: Sunrise, label: "Tomorrow" }
    : { date: today, icon: Sun, label: "Today" };
  const { days, rest } = rowMenu(task, actions, canMove, today);
  const menuRef = React.use(RowMenuContext);

  function run(action: () => void) {
    swipeable.current?.close();
    action();
  }

  // A full swipe carries the row off the screen, and a list that drops the
  // task takes it from there. A row its list keeps comes back as what the
  // swipe made it: once it is off the screen and past the beat, in which it
  // is only shown as done. Until it is back, what it uncovered goes on
  // saying what the swipe did.
  const [swiped, setSwiped] = React.useState<{
    isOff: boolean;
    wasDone: boolean;
  } | null>(null);
  const isInBeat = completing && task.status !== "done";
  const isBackDue = swiped?.isOff === true && !isInBeat;
  React.useEffect(() => {
    if (isBackDue) {
      swipeable.current?.close();
    }
  }, [isBackDue]);
  const swipeUndoes = swiped ? swiped.wasDone : task.status === "done";

  /** From the circle or the menu. A swipe has given its own tap by then. */
  function toggleDone() {
    impactHaptic("Light");
    setTapped(!isDone);
    React.startTransition(() => actions.onToggleDone(task));
  }

  const row = (
    <ReanimatedSwipeable
      animationOptions={SWIPE_SPRING}
      enabled={selected === null}
      onSwipeableClose={() => setSwiped(null)}
      onSwipeableOpen={(direction) => {
        if (direction === "right") {
          setSwiped((was) => was && { ...was, isOff: true });
        }
      }}
      onSwipeableWillOpen={(direction) => {
        if (direction === "right") {
          // Let go past half the row. The tick's beat and its write take
          // about as long as the row takes to leave the screen.
          setSwiped({ isOff: false, wasDone: task.status === "done" });
          actions.onToggleDone(task);
        } else if (swipeable.current) {
          onShowButtons(swipeable.current);
        }
      }}
      overshootFriction={8}
      ref={swipeable}
      renderLeftActions={(opened, moved) => (
        <TickSwipe
          icon={swipeUndoes ? Undo2 : Check}
          label={swipeUndoes ? "Not done" : "Done"}
          moved={moved}
          opened={opened}
        />
      )}
      renderRightActions={(opened) => (
        <View className="flex-row">
          {canMove ? (
            <SwipeAction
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
        <Link asChild href={`/task/${task.id}`} onPress={held.hold}>
          <Link.Trigger>
            <Pressable
              accessibilityElementsHidden={selected !== null}
              accessibilityRole="button"
              className={cn(
                "gap-1 pr-4 active:opacity-60",
                size.padding,
                held.isHeld && "opacity-60"
              )}
              onPressIn={() => prefetchPage(`/task/${task.id}`)}
              onPressOut={endPagePress}
              style={{ ...HOVER, paddingLeft: size.inset }}
            >
              <Text
                className={cn(
                  size.title,
                  isDone && "text-muted-foreground line-through"
                )}
                numberOfLines={2}
              >
                <MatchText search={search} text={task.title} />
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
          {menuRef ? null : (
            <Link.Menu>
              {linkAction(doneAction(isDone, toggleDone))}
              <Link.Menu inline>{days.map(linkAction)}</Link.Menu>
              {rest.map(linkAction)}
            </Link.Menu>
          )}
        </Link>
        {/* Over the row, not inside it, so the row and the circle are each
            one thing to VoiceOver. The row's left padding is its space. */}
        <Checkbox
          accessibilityElementsHidden={selected !== null}
          accessibilityLabel={`Done: ${task.title}`}
          // While selecting, the circle is the selection mark.
          checked={selected ?? isDone}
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
            onPress={() => actions.onSelect?.(task)}
          />
        )}
      </View>
    </ReanimatedSwipeable>
  );
  if (!menuRef) {
    return row;
  }
  // While tasks are being selected, it has none, as the phone's row.
  const items =
    selected === null ? [doneAction(isDone, toggleDone), ...days, ...rest] : [];
  return (
    <BlockMenu
      items={items}
      onSelect={(id) => items.find((item) => item.id === id)?.run()}
      ref={menuRef}
      title={task.title}
    >
      {row}
    </BlockMenu>
  );
});
