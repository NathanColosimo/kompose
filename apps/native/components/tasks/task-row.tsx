import { mirroredBlock } from "@kompose/api/routers/task/blocks";
import type { Task, TaskBlock } from "@kompose/api/routers/task/contract";
import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import type { SubtaskFacts } from "@kompose/state/atoms/tasks";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import { taskSteps } from "@kompose/state/checklist";
import { lineWith } from "@kompose/state/match-parts";
import { blockState } from "@kompose/state/task-blocks";
import { taskQuickMoves, taskRowDuration } from "@kompose/state/task-row";
import { matchedNotes } from "@kompose/state/task-search";
import { formatDue, formatPlan } from "@kompose/state/temporal-utils";
import { Link, router } from "expo-router";
import { atom, useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import ListChecks from "lucide-react-native/icons/list-checks";
import Repeat from "lucide-react-native/icons/repeat";
import Sun from "lucide-react-native/icons/sun";
import Sunrise from "lucide-react-native/icons/sunrise";
import React from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import ReanimatedSwipeable, {
  SwipeDirection,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { FadeOut, LinearTransition } from "react-native-reanimated";
import { Temporal } from "temporal-polyfill";
import { TagGlyph } from "@/components/tags/tag-glyph";
import {
  BUTTON_THRESHOLD,
  SWIPE_ACTION_WIDTH,
  SWIPE_OPTIONS,
  SwipeButtons,
  TickSwipe,
} from "@/components/tasks/swipe-actions";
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
  onDelete: (task: Task) => void;
  /** Moves the task to a day, or to the inbox with `null`. */
  onMoveTo: (task: Task, startDate: Temporal.PlainDate | null) => void;
  /** A list with no select mode leaves it out, and the menu has no Select. */
  onSelect?: (task: Task) => void;
  onToggleDone: (task: Task) => void;
  onWorked: (task: Task, block: TaskBlock) => void;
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
  task: Task,
  actions: TaskRowActions,
  moves: ReturnType<typeof taskQuickMoves>,
  today: Temporal.PlainDate
) {
  const isToday = task.startDate?.equals(today) ?? false;
  const quickDay =
    moves && isToday
      ? { date: moves.tomorrow, icon: Sunrise, label: "Tomorrow" }
      : { date: today, icon: Sun, label: "Today" };
  const days: MenuAction[] = [];
  const move = (
    id: string,
    title: string,
    icon: MenuAction["icon"],
    day: Temporal.PlainDate | null
  ) => days.push({ icon, id, run: () => actions.onMoveTo(task, day), title });
  if (moves && !isToday) {
    move("today", "Do today", "sun.max", today);
  }
  if (moves?.canMoveToTomorrow) {
    move("tomorrow", "Do tomorrow", "sunrise", moves.tomorrow);
  }
  if (moves) {
    days.push({
      icon: "calendar.badge.plus",
      id: "pick-date",
      run: () =>
        router.push({ params: { id: task.id }, pathname: "/pick-date" }),
      title: "Pick a date…",
    });
  }
  if (moves?.canMoveToInbox) {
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
  return { days, quickDay, rest };
}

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
    detail: "text-[13px] leading-5",
    icon: 13,
    inset: 54,
    padding: "py-3",
    title: "text-[17px] leading-[22px]",
  },
  sidebar: {
    circle: 22,
    circleTop: 5,
    detail: "text-[12px] leading-5",
    icon: 12,
    inset: 50,
    padding: "py-2.5",
    title: "text-[15px] leading-[20px]",
  },
} as const;

function useRowSize() {
  return ROW_SIZES[useWorkspaceRole() === "sidebar" ? "sidebar" : "list"];
}

export function TaskDetail({
  children,
  danger = false,
  icon,
  label,
}: {
  children: string;
  danger?: boolean;
  icon?: LucideIcon;
  label?: string;
}) {
  const tint = danger ? "text-destructive" : "text-muted-foreground";
  const size = useRowSize();
  return (
    <View className="flex-row items-center gap-1">
      {icon ? <Icon as={icon} className={tint} size={size.icon} /> : null}
      <Text
        accessibilityLabel={label}
        className={cn(size.detail, tint)}
        numberOfLines={1}
      >
        {children}
      </Text>
    </View>
  );
}

/**
 * "Worked 1h?" on a row that opens the task. VoiceOver takes the row as one
 * thing, so the row needs this as an accessibility action too.
 */
export function WorkedButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const size = useRowSize();
  return (
    <Pressable
      accessibilityRole="button"
      // The margin takes back the border: it is as tall as a line of facts.
      className="border-foreground/20 dark:border-foreground/30 -my-px shrink rounded-md border px-1.5 active:opacity-60"
      // None at the top, where the title is: a tap there opens the task.
      hitSlop={{ bottom: 12, left: 8, right: 8 }}
      onPress={() => {
        impactHaptic("Light");
        onPress();
      }}
    >
      <Text className={size.detail} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Tags as their icons, and by name where the name is what a search found. */
export const tagDetails = (
  tags: Task["tags"],
  size: { detail: string; icon: number } = ROW_SIZES.list,
  match?: { ids: ReadonlySet<string>; search: string }
) =>
  tags.map((tag) => (
    <View
      accessibilityLabel={tag.name}
      className="min-h-5 max-w-full flex-row items-center gap-1"
      // A view that only lays out is flattened away, and its label with it.
      collapsable={false}
      key={tag.id}
    >
      <TagGlyph size={size.icon} tag={tag} />
      {match?.ids.has(tag.id) ? (
        <Text
          className={cn("text-muted-foreground shrink", size.detail)}
          numberOfLines={1}
        >
          <MatchText search={match.search} text={tag.name} />
        </Text>
      ) : null}
    </View>
  ));

export function taskStepDetail(task: Task, subtasks: SubtaskFacts | undefined) {
  const steps = taskSteps(task, subtasks);
  if (!steps) {
    return null;
  }
  return {
    icon: ListChecks,
    label: `${steps.done}/${steps.total}`,
    spoken: `${steps.done} of ${steps.total} steps done`,
  };
}

/** `day` has passed with the task still to do. */
const isLate = (
  day: Temporal.PlainDate,
  today: Temporal.PlainDate,
  isDone: boolean
) => !isDone && Temporal.PlainDate.compare(day, today) < 0;

function PlannedDay({
  isDayListed = false,
  isDone,
  task: { dueDate, startDate, startTime },
  today,
}: {
  isDayListed: boolean | undefined;
  isDone: boolean;
  task: Task;
  today: Temporal.PlainDate;
}) {
  const plan =
    startDate &&
    formatPlan({ dueDate, startDate, startTime }, today, isDayListed);
  return plan ? (
    <TaskDetail danger={isLate(startDate, today, isDone)}>{plan}</TaskDetail>
  ) : null;
}

function TaskDetails({
  asked,
  isDayListed,
  isDone,
  isUnderDone,
  onWorked,
  search,
  subtasks,
  tags,
  task,
  today,
}: {
  /** The block to ask about: "Worked today?". */
  asked: TaskBlock | null;
  isDayListed: boolean | undefined;
  isDone: boolean;
  isUnderDone: boolean | undefined;
  onWorked: () => void;
  search: string;
  subtasks: SubtaskFacts | undefined;
  tags: Task["tags"];
  task: Task;
  today: Temporal.PlainDate;
}) {
  const steps = taskStepDetail(task, subtasks);
  const duration = asked ? null : taskRowDuration(task);
  const size = useRowSize();
  const { fontScale } = useWindowDimensions();
  const matches = search
    ? new Set(
        tags.filter((tag) => lineWith(tag.name, search)).map((tag) => tag.id)
      )
    : undefined;
  return (
    <View className="flex-row items-center gap-2.5">
      {asked ? (
        <WorkedButton
          label={`Worked ${asked.startDate.equals(today) ? "today" : formatShortDate(asked.startDate)}?`}
          onPress={onWorked}
        />
      ) : null}
      {/* One line, with what matters most first: in a search, the tag it
          found. What doesn't fit wraps onto a second line that's cut off, so
          it drops out whole. */}
      <View
        className="flex-1 flex-row flex-wrap items-center gap-x-2.5 overflow-hidden"
        style={{ maxHeight: 20 * fontScale }}
      >
        {matches?.size
          ? tagDetails(tags, size, { ids: matches, search })
          : null}
        {asked || isUnderDone ? null : (
          <PlannedDay
            isDayListed={isDayListed}
            isDone={isDone}
            task={task}
            today={today}
          />
        )}
        {task.dueDate ? (
          <TaskDetail danger={isLate(task.dueDate, today, isDone)}>
            {formatDue(task.dueDate, today)}
          </TaskDetail>
        ) : null}
        {duration ? (
          <TaskDetail
            label={
              task.blocks.length
                ? undefined
                : spokenDuration(task.durationMinutes)
            }
          >
            {duration}
          </TaskDetail>
        ) : null}
        {steps ? (
          <TaskDetail icon={steps.icon} label={steps.spoken}>
            {steps.label}
          </TaskDetail>
        ) : null}
        {task.seriesMasterId ? (
          <View className="min-h-5 justify-center">
            <Icon
              accessibilityLabel="Repeats"
              as={Repeat}
              className="text-muted-foreground"
              size={size.icon}
            />
          </View>
        ) : null}
        {matches?.size ? null : tagDetails(tags, size)}
        {subtasks?.parentTitle === undefined ? null : (
          <Text
            className={cn("text-muted-foreground min-w-24 flex-1", size.detail)}
            numberOfLines={1}
          >
            in {subtasks.parentTitle || "(No title)"}
          </Text>
        )}
      </View>
    </View>
  );
}

/** The checklist and notes from where they have what the title lacks. */
function MatchedNotes({ search, task }: { search: string; task: Task }) {
  const size = useRowSize();
  const notes = matchedNotes(task, search);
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
  if (tapped === listDone) {
    setTapped(null);
  }
  return [tapped ?? listDone, setTapped] as const;
}

/** `block`, once it has ended without being marked worked. */
function useAskedBlock(block: TaskBlock | undefined) {
  // An atom of its own, so the clock redraws only a row that starts to ask.
  const asked = React.useMemo(
    () =>
      atom((get) =>
        block && blockState(block, get(nowZonedDateTimeAtom)) === "unmarked"
          ? block
          : null
      ),
    [block]
  );
  return useAtomValue(asked);
}

// The buttons a swipe uncovers are a third of what a row costs. Until they're
// built each side still has their width, which the swipeable measures as the
// row starts to move.
function useTouched(hasButtons: boolean) {
  const [touched, setTouched] = React.useState(false);
  return [hasButtons || touched, () => setTouched(true)] as const;
}

// Memoized: each chip tap tells a list's rows whether it is on screen, and
// no row's own props change then.
export const TaskRow = React.memo(function TaskRowInner({
  actions,
  completing,
  hasButtons,
  hiddenTagId,
  isDayListed,
  isUnderDone,
  onShowButtons,
  search,
  selected,
  task,
  today,
}: {
  actions: TaskRowActions;
  /** Just marked done: it shows as done before the write that makes it so. */
  completing: boolean;
  /** False leaves the buttons a swipe uncovers to be built on a touch. */
  hasButtons: boolean;
  /** In a tag's own list, rows don't repeat that tag. */
  hiddenTagId: string | null;
  /** The list says the day it's planned for. */
  isDayListed?: boolean;
  /** Under "Done", where a planned day would read as the day it was finished. */
  isUnderDone?: boolean;
  onShowButtons: (row: SwipeableMethods) => void;
  search: string;
  /** While tasks are being selected, whether this is one. Otherwise null. */
  selected: boolean | null;
  task: Task;
  today: Temporal.PlainDate;
}) {
  const swipeable = React.useRef<SwipeableMethods>(null);
  const tags = task.tags.filter((tag) => tag.id !== hiddenTagId);
  const [isDone, setTapped] = useTapped(completing || task.status === "done");
  const asked = useAskedBlock(isDone ? undefined : mirroredBlock(task.blocks));
  const subtasks = useAtomValue(subtaskFactsAtomFamily(task.id));
  // Finishing a parent with open subtasks asks first (`useTaskTicks`), and
  // the row shows the tick once it's answered.
  const asksFirst =
    !isDone && subtasks !== undefined && subtasks.done < subtasks.total;
  const surface = useSurfaceClass();
  const size = useRowSize();
  const held = useHeldPress();

  const moves = taskQuickMoves(task, today, isDone);
  const { days, quickDay, rest } = rowMenu(task, actions, moves, today);
  const menuRef = React.use(RowMenuContext);

  function run(action: () => void) {
    swipeable.current?.close();
    action();
  }

  function showButtons() {
    if (swipeable.current) {
      onShowButtons(swipeable.current);
    }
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
  const [isBuilt, touch] = useTouched(hasButtons);

  /** From the circle or the menu. A swipe has given its own tap by then. */
  function toggleDone() {
    impactHaptic("Light");
    if (!asksFirst) {
      setTapped(!isDone);
    }
    React.startTransition(() => actions.onToggleDone(task));
  }

  function markWorked() {
    if (asked) {
      actions.onWorked(task, asked);
    }
  }

  const row = (
    <ReanimatedSwipeable
      {...SWIPE_OPTIONS}
      enabled={selected === null}
      onSwipeableClose={() => setSwiped(null)}
      onSwipeableOpen={(direction) => {
        if (direction === SwipeDirection.RIGHT) {
          setSwiped((was) => was && { ...was, isOff: true });
        }
      }}
      onSwipeableOpenStartDrag={(direction) => {
        if (direction === SwipeDirection.LEFT) {
          showButtons();
        }
      }}
      onSwipeableWillOpen={(direction) => {
        if (direction === SwipeDirection.RIGHT) {
          // Let go past half the row. The tick's beat and its write take
          // about as long as the row takes to leave the screen.
          setSwiped({ isOff: false, wasDone: task.status === "done" });
          actions.onToggleDone(task);
        } else {
          showButtons();
        }
      }}
      ref={swipeable}
      renderLeftActions={(opened, moved) =>
        isBuilt ? (
          <TickSwipe done={swipeUndoes} moved={moved} opened={opened} />
        ) : (
          <View className="w-full" />
        )
      }
      renderRightActions={(opened) =>
        isBuilt ? (
          <SwipeButtons
            action={
              moves
                ? {
                    icon: quickDay.icon,
                    label: quickDay.label,
                    onPress: () =>
                      run(() => actions.onMoveTo(task, quickDay.date)),
                  }
                : undefined
            }
            onDelete={() => run(() => actions.onDelete(task))}
            opened={opened}
          />
        ) : (
          <View style={{ width: SWIPE_ACTION_WIDTH * (moves ? 2 : 1) }} />
        )
      }
      rightThreshold={BUTTON_THRESHOLD}
    >
      <View
        className={selected ? "bg-secondary" : surface}
        // Not taken off once built: without it React Native moves what's inside
        // to another parent, which ends the hold that opens the menu.
        onTouchStart={touch}
      >
        <Link asChild href={`/task/${task.id}`} onPress={held.hold}>
          <Link.Trigger>
            <Pressable
              accessibilityActions={
                asked ? [{ label: "Mark worked", name: "worked" }] : undefined
              }
              accessibilityElementsHidden={selected !== null}
              accessibilityRole="button"
              className={cn(
                "pr-4 active:opacity-60",
                size.padding,
                held.isHeld && "opacity-60"
              )}
              onAccessibilityAction={markWorked}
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
                asked={asked}
                isDayListed={isDayListed}
                isDone={isDone}
                isUnderDone={isUnderDone}
                onWorked={markWorked}
                search={search}
                subtasks={subtasks}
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
          asks={selected === null && asksFirst}
          // While selecting, the circle is the selection mark.
          checked={selected ?? isDone}
          // In the full list the slop brings the 34pt height to 44pt.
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
