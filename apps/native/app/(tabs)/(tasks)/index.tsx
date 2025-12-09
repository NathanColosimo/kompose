import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { keyForMove } from "@kompose/api/routers/task/order";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTagTaskSections } from "@kompose/state/hooks/use-tag-task-sections";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTaskSections } from "@kompose/state/hooks/use-task-sections";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { getSystemTimeZone } from "@kompose/state/temporal-utils";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue } from "jotai";
import React from "react";
import type { LayoutChangeEvent, ScrollViewInstance } from "react-native";
import {
  AccessibilityInfo,
  Alert,
  RefreshControl,
  ScrollView,
} from "react-native";
import { GestureDetector, useTapGesture } from "react-native-gesture-handler";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  useAnimatedRef,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { Temporal } from "temporal-polyfill";
import { FormChip } from "@/components/form/form";
import { inDragOrder } from "@/components/reorder/row-slots";
import type { RowScroll } from "@/components/reorder/use-row-drag";
import { RowCopy, useRowDrag } from "@/components/reorder/use-row-drag";
import { TabTitle } from "@/components/tab-title";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { tagIconMap } from "@/components/tags/tag-icon-map";
import {
  COMPLETED_NOTICE_HEIGHT,
  CompletedNotice,
} from "@/components/tasks/completed-notice";
import { newTaskFromLink } from "@/components/tasks/new-task-link";
import { SelectionBar } from "@/components/tasks/selection-bar";
import type { TaskComposerHandle } from "@/components/tasks/task-composer";
import { TaskComposer } from "@/components/tasks/task-composer";
import type { TaskRowActions } from "@/components/tasks/task-row";
import { ROW_LEAVES, ROW_MOVES, TaskRow } from "@/components/tasks/task-row";
import { selectedTaskIdsAtom } from "@/components/tasks/task-selection";
import { upcomingSections } from "@/components/tasks/upcoming-tasks";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { askDeleteTask } from "@/lib/scope-alert";
import { cn } from "@/lib/utils";

interface TaskSection {
  data: TaskSelectDecoded[];
  movable?: boolean;
  title: string;
  tone?: "overdue";
}

/**
 * How long a row stays, checked, after it is marked done: long enough for
 * the check to be seen in its place before the row starts to leave. The
 * check is on screen for about 200 ms by then, with the time the write and
 * the next frame take.
 */
const COMPLETE_BEAT_MS = 100;

const KEPT_ROWS = 30;
/** A screenful. */
const FIRST_ROWS = 12;

// Beside the screen, where `removeClippedSubviews` takes a hidden list's rows
// out of the window but keeps them built (`display: none` takes them down).
const OFF_SCREEN = {
  left: "200%",
  position: "absolute",
  top: 0,
  width: "100%",
} as const;

const staged = (top: number) =>
  ({ left: 0, position: "absolute", top, width: "100%" }) as const;

/** The chip's `Pressable` still dims it, and is how VoiceOver picks it. */
function ChipTap({
  children,
  id,
  onPick,
  onStage,
  swap,
}: {
  children: React.ReactElement;
  id: string;
  onPick: (list: string) => void;
  onStage: (list: string | null) => void;
  swap: SharedValue<string | null>;
}) {
  const tap = useTapGesture({
    onActivate: () => {
      "worklet";
      swap.set(id);
      scheduleOnRN(onPick, id);
    },
    onBegin: () => {
      "worklet";
      scheduleOnRN(onStage, id);
    },
    onFinalize: (event) => {
      "worklet";
      if (event.canceled) {
        scheduleOnRN(onStage, null);
      }
    },
  });
  return <GestureDetector gesture={tap}>{children}</GestureDetector>;
}

/** Well under the 500 ms at which iOS opens the row's menu. */
const ROW_HOLD_MS = 250;
const HELD_ROW = { opacity: 0 };

const BAR_BUTTON_FONT = { fontFamily: "Sentient-Medium" };

type TaskListItem =
  | { count: number; title: string; tone?: "overdue"; type: "header" }
  | { movable: boolean; type: "task"; task: TaskSelectDecoded };

const taskIdOf = (item: TaskListItem) =>
  item.type === "task" ? item.task.id : null;

const movableTasks = (items: TaskListItem[]) =>
  items.flatMap((item) =>
    item.type === "task" && item.movable ? [item.task] : []
  );

function buildSectionItems(sections: TaskSection[]): TaskListItem[] {
  const items: TaskListItem[] = [];
  for (const section of sections) {
    if (section.data.length === 0) {
      continue;
    }
    items.push({
      count: section.data.length,
      title: section.title,
      tone: section.tone,
      type: "header",
    });
    for (const task of section.data) {
      items.push({ movable: section.movable ?? false, task, type: "task" });
    }
  }
  return items;
}

const CHIP_EDGE = 16;

function ListChips({
  list,
  onBottom,
  onPick,
  onStage,
  swap,
  tags,
}: {
  list: string;
  /** Where the row of chips ends, which is where the lists start. */
  onBottom: (y: number) => void;
  onPick: (list: string) => void;
  /** A finger came down on a chip (the list's ID), or left it (null). */
  onStage: (list: string | null) => void;
  /** The list a tap is showing, set on the UI thread (`ChipTap`). */
  swap: SharedValue<string | null>;
  tags: TagSelect[];
}) {
  const scroll = React.useRef<ScrollViewInstance>(null);
  const chips = React.useRef(new Map<string, { width: number; x: number }>());
  const shown = React.useRef({ width: 0, x: 0 });

  function reveal(id: string, animated: boolean) {
    const chip = chips.current.get(id);
    const { width, x } = shown.current;
    if (!(chip && width)) {
      return;
    }
    const left = chip.x - CHIP_EDGE;
    const right = chip.x + chip.width + CHIP_EDGE - width;
    if (left < x) {
      scroll.current?.scrollTo({ animated, x: Math.max(left, 0) });
    } else if (right > x) {
      scroll.current?.scrollTo({ animated, x: right });
    }
  }

  // The row's scroll is native, outside React: it follows the list.
  const revealList = React.useEffectEvent((id: string) => reveal(id, true));
  React.useEffect(() => {
    revealList(list);
  }, [list]);

  /** A chip's place, kept; the active one's moving (a tag added before it) shows it. */
  function chipLayout(id: string) {
    return ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
      chips.current.set(id, layout);
      if (id === list) {
        reveal(id, false);
      }
    };
  }

  function namedChip(id: string, label: string) {
    return (
      <ChipTap id={id} onPick={onPick} onStage={onStage} swap={swap}>
        <FormChip
          active={list === id}
          onLayout={chipLayout(id)}
          onPress={() => onPick(id)}
        >
          {label}
        </FormChip>
      </ChipTap>
    );
  }

  return (
    <ScrollView
      // iOS has no tablist trait; "tabbar" makes VoiceOver say "tab, 1 of 3".
      accessibilityRole="tabbar"
      contentContainerClassName="gap-2 px-4 pt-1 pb-2"
      horizontal
      onLayout={({ nativeEvent: { layout } }) => {
        shown.current.width = layout.width;
        onBottom(layout.y + layout.height);
        reveal(list, false);
      }}
      onScroll={({ nativeEvent: { contentOffset } }) => {
        shown.current.x = contentOffset.x;
      }}
      ref={scroll}
      scrollEventThrottle={16}
      showsHorizontalScrollIndicator={false}
    >
      {namedChip("inbox", "Inbox")}
      {namedChip("today", "Today")}
      {namedChip("upcoming", "Upcoming")}
      {tags.map((tag) => {
        const active = tag.id === list;
        return (
          <ChipTap
            id={tag.id}
            key={tag.id}
            onPick={onPick}
            onStage={onStage}
            swap={swap}
          >
            <FormChip
              accessibilityLabel={tag.name}
              active={active}
              onLayout={chipLayout(tag.id)}
              onPress={() => onPick(tag.id)}
            >
              {active ? (
                // The tag's own ink is too dark to see on the dark chip.
                <Icon
                  as={tagIconMap[tag.icon]}
                  className="text-background"
                  size={15}
                />
              ) : (
                <TagGlyph
                  className="text-muted-foreground"
                  size={15}
                  tag={tag}
                />
              )}
              <Text className={cn("text-[15px]", active && "text-background")}>
                {tag.name}
              </Text>
            </FormChip>
          </ChipTap>
        );
      })}
    </ScrollView>
  );
}

function EmptyMessage({ children }: { children: string }) {
  return (
    <Text className="text-muted-foreground px-8 pt-16 text-center">
      {children}
    </Text>
  );
}

function TaskRows({
  actions,
  completing,
  hiddenTagId,
  isShown,
  items,
  onShowButtons,
  reorder,
  selected,
  today,
}: {
  actions: TaskRowActions;
  completing: ReadonlySet<string>;
  hiddenTagId: string | null;
  isShown: boolean;
  items: TaskListItem[];
  onShowButtons: (row: SwipeableMethods) => void;
  reorder: Pick<
    ReturnType<typeof useRowDrag>,
    "copy" | "heldId" | "onRowLayout" | "order"
  >;
  selected: ReadonlySet<string> | null;
  today: Temporal.PlainDate;
}) {
  const timeZone = getSystemTimeZone();
  // Only the list on screen animates: a hidden row that kept its exit
  // would fade out over the list that replaces it.
  const moves = isShown ? ROW_MOVES : undefined;
  const leaves = isShown ? ROW_LEAVES : undefined;
  const { heldId, onRowLayout, order } = reorder;
  const drawn = order ? inDragOrder(items, order, taskIdOf) : items;
  const held = heldId
    ? items.find((item) => taskIdOf(item) === heldId)
    : undefined;
  const row = (task: TaskSelectDecoded) => (
    <TaskRow
      actions={actions}
      completing={completing.has(task.id)}
      hiddenTagId={hiddenTagId}
      onShowButtons={onShowButtons}
      selected={selected ? selected.has(task.id) : null}
      task={task}
      timeZone={timeZone}
      today={today}
    />
  );
  return (
    <>
      {drawn.map((item) =>
        item.type === "header" ? (
          <Animated.View
            accessibilityLabel={`${item.title}, ${item.count} ${item.count === 1 ? "task" : "tasks"}`}
            accessibilityRole="header"
            accessible
            className="bg-background flex-row items-baseline gap-1.5 px-4 pt-6 pb-1"
            exiting={leaves}
            key={`header-${item.title}`}
            layout={moves}
          >
            <Text
              className={cn(
                "font-sans-medium text-[15px]",
                item.tone === "overdue"
                  ? "text-destructive"
                  : "text-muted-foreground"
              )}
            >
              {item.title}
            </Text>
            <Text className="text-muted-foreground text-[13px]">
              {item.count}
            </Text>
          </Animated.View>
        ) : (
          <Animated.View
            exiting={leaves}
            key={item.task.id}
            layout={moves}
            onLayout={
              item.movable
                ? (event) => onRowLayout(item.task.id, event)
                : undefined
            }
            style={item.task.id === heldId ? HELD_ROW : undefined}
          >
            {row(item.task)}
          </Animated.View>
        )
      )}
      {held?.type === "task" ? (
        <RowCopy className="bg-background" copy={reorder.copy}>
          {row(held.task)}
        </RowCopy>
      ) : null}
    </>
  );
}

function useListItems(list: string) {
  const today = useAtomValue(todayPlainDateAtom);
  const {
    tasksQuery,
    inboxTasks,
    overdueTasks,
    plannedTasks,
    unplannedTasks,
    doneTasks,
  } = useTaskSections();
  const isTag = !(list === "inbox" || list === "today" || list === "upcoming");
  const tagged = useTagTaskSections(isTag ? list : null);

  let items: TaskListItem[];
  let empty: React.ReactElement;
  if (isTag) {
    items = buildSectionItems([
      { data: tagged.overdueTasks, title: "Overdue", tone: "overdue" },
      { data: tagged.todoTasks, title: "To do" },
      { data: tagged.doneTasks, title: "Done" },
    ]);
    empty = <EmptyMessage>No tasks with this tag yet.</EmptyMessage>;
  } else if (list === "today") {
    // In the web Today view's order.
    items = buildSectionItems([
      { data: overdueTasks, title: "Overdue", tone: "overdue" },
      { data: unplannedTasks, movable: true, title: "Unplanned" },
      { data: plannedTasks, title: "Planned" },
      { data: doneTasks, title: "Done" },
    ]);
    empty = <EmptyMessage>Nothing planned for today.</EmptyMessage>;
  } else if (list === "upcoming") {
    items = buildSectionItems(upcomingSections(tasksQuery.data ?? [], today));
    empty = <EmptyMessage>Nothing planned or due after today.</EmptyMessage>;
  } else {
    items = inboxTasks.map((task) => ({ movable: true, task, type: "task" }));
    empty = (
      <EmptyMessage>Your inbox is empty. Tap + to add a task.</EmptyMessage>
    );
  }
  if (tasksQuery.isLoading) {
    empty = <EmptyMessage>Loading tasks…</EmptyMessage>;
  }
  return { empty, isTag, items, today };
}

function TaskList({
  actions,
  completing,
  isShown,
  list,
  listTop,
  swap,
  onReorder,
  onShowButtons,
  rows,
  scroll,
  selected,
}: {
  actions: TaskRowActions;
  completing: ReadonlySet<string>;
  isShown: boolean;
  /** "inbox", "today", "upcoming", or a tag's ID. */
  list: string;
  /** Where the lists start, while a finger is on this list's chip; else null. */
  listTop: number | null;
  onReorder: (id: string, sortKey: string) => void;
  /** The list a chip's tap is showing, ahead of React (`ChipTap`). */
  swap: SharedValue<string | null>;
  onShowButtons: (row: SwipeableMethods) => void;
  rows: number;
  scroll: RowScroll;
  /** Null when not selecting. */
  selected: ReadonlySet<string> | null;
}) {
  const { empty, isTag, items, today } = useListItems(list);

  const laterItems = React.useDeferredValue(items);
  const laterRows = React.useDeferredValue(rows);
  const laterSelected = React.useDeferredValue(selected);
  const laterCompleting = React.useDeferredValue(completing);
  const source = isShown ? items : laterItems;
  const drawn = source.slice(
    0,
    isShown ? Math.max(laterRows, FIRST_ROWS) : laterRows
  );

  const waiting = listTop === null ? OFF_SCREEN : staged(listTop);
  const isStaged = listTop !== null;
  const swapStyle = useAnimatedStyle(() => {
    const to = swap.get();
    if (to === null) {
      return { opacity: isStaged && !isShown ? 0 : 1 };
    }
    return { opacity: to === list ? 1 : 0 };
  });

  const canReorder = isShown && selected === null;
  const { containerRef, copy, gesture, heldId, onRowLayout, order } =
    useRowDrag({
      enabled: canReorder,
      holdMs: ROW_HOLD_MS,
      // Among every movable task, drawn yet or not: the last row drawn may
      // have others after it.
      onMove: ({ from, id, to }) =>
        onReorder(
          id,
          keyForMove(movableTasks(items), { from, now: Date.now(), to })
        ),
      run: canReorder ? movableTasks(drawn).map((task) => task.id) : [],
      scroll,
    });

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        accessibilityElementsHidden={!isShown}
        // Without it React Native drops the view while it has no style, and
        // showing or hiding the list moves every row to another parent.
        collapsable={false}
        pointerEvents={isShown ? "auto" : "none"}
        ref={containerRef}
        style={[isShown ? undefined : waiting, swapStyle]}
      >
        {drawn.length === 0 ? (
          empty
        ) : (
          <TaskRows
            actions={actions}
            completing={isShown ? completing : laterCompleting}
            hiddenTagId={isTag ? list : null}
            isShown={isShown}
            items={drawn}
            onShowButtons={onShowButtons}
            reorder={{ copy, heldId, onRowLayout, order }}
            selected={isShown ? selected : laterSelected}
            today={today}
          />
        )}
      </Animated.View>
    </GestureDetector>
  );
}

export default function TasksScreen() {
  const refreshTint = useColor("refreshTint");
  const timeZone = getSystemTimeZone();
  const today = useAtomValue(todayPlainDateAtom);
  const router = useRouter();

  const { deleteTask, tasksQuery, updateTask } = useTasks();
  // A mutation is a new object on every render; its `mutate` is not, and
  // every row is drawn again when what it calls changes.
  const { mutate: update, mutateAsync: updateAndWait } = updateTask;
  const { mutate: remove } = deleteTask;

  const { tagsQuery } = useTags();
  const tags = tagsQuery.data ?? [];

  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const rowScroll: RowScroll = {
    // In a tab, the bottom inset is the tab bar's height.
    bars: { bottom: useSafeAreaInsets().bottom, top: useHeaderHeight() },
    offset: useScrollOffset(scrollRef),
    ref: scrollRef,
  };

  const lists = ["inbox", "today", "upcoming", ...tags.map((tag) => tag.id)];
  const [picked, setPicked] = React.useState("inbox");
  const [pressedList, setPressedList] = React.useState<string | null>(null);
  const [listTop, setListTop] = React.useState(0);
  const swap = useSharedValue<string | null>(null);
  // A tag deleted while its list is open leaves the inbox on screen.
  const list = lists.includes(picked) ? picked : "inbox";
  const committedList = React.useRef(list);
  React.useLayoutEffect(() => {
    if (committedList.current !== list) {
      committedList.current = list;
      swap.set(null);
    }
  });
  const [moreRows, setMoreRows] = React.useState(0);
  /** The height of the rows when the list on screen last drew more. */
  const grewAt = React.useRef(0);
  // The hidden lists are built one per idle callback, in two rounds:
  // `FIRST_ROWS` each, then the rest of `KEPT_ROWS`.
  const [drawnLists, setDrawnLists] = React.useState(0);
  const isLoaded = tasksQuery.data !== undefined;
  React.useEffect(() => {
    if (!isLoaded || drawnLists >= 2 * lists.length) {
      return;
    }
    const idle = requestIdleCallback(() =>
      React.startTransition(() => setDrawnLists(drawnLists + 1))
    );
    return () => cancelIdleCallback(idle);
  }, [drawnLists, isLoaded, lists.length]);

  const composer = React.useRef<TaskComposerHandle>(null);
  // A widget's link. Its params are cleared once read, so it works again.
  const link = useLocalSearchParams<{
    compose?: string;
    start?: string;
    tag?: string;
    view?: string;
  }>();
  const isLinkReady =
    Boolean(link.compose || link.view) && !(link.tag && tagsQuery.isPending);
  // Not a layout effect: the header re-renders with the link, and the search
  // bar's ref is empty until its own layout effect has run.
  React.useEffect(() => {
    if (!isLinkReady) {
      return;
    }
    router.setParams({
      compose: undefined,
      start: undefined,
      tag: undefined,
      view: undefined,
    });
    if (link.view === "today") {
      setPicked("today");
    }
    const linked = newTaskFromLink(
      { compose: link.compose, start: link.start, tag: link.tag },
      Temporal.Now.zonedDateTimeISO(timeZone),
      tagsQuery.data?.map((tag) => tag.id) ?? []
    );
    if (linked) {
      composer.current?.open(linked);
    }
  }, [
    isLinkReady,
    link.compose,
    link.start,
    link.tag,
    link.view,
    router,
    tagsQuery.data,
    timeZone,
  ]);

  const [isRefreshing, setIsRefreshing] = React.useState(false);

  function handleRefresh() {
    setIsRefreshing(true);
    tasksQuery.refetch().finally(() => {
      setIsRefreshing(false);
    });
  }

  // Tasks marked done here whose write hasn't settled. Each shows as done
  // in its place for a beat, and only then is written and leaves.
  const [completing, setCompleting] = React.useState<ReadonlySet<string>>(
    new Set()
  );
  // The beats still running, by task ID. One that has started ends in its
  // write, whichever list or tab is on screen by then.
  const beats = React.useRef(new Map<string, ReturnType<typeof setTimeout>>());
  /** What the Undo notice says, and the tasks it is about, by ID. */
  const [completed, setCompleted] = React.useState<{
    ids: string[];
    message: string;
  } | null>(null);

  const [selected, setSelected] = useAtom(selectedTaskIdsAtom);
  const selectedTasks = selected
    ? (tasksQuery.data ?? []).filter((task) => selected.has(task.id))
    : [];
  const selectedTodo = selectedTasks.filter((task) => task.status !== "done");
  // Select All is about the list on screen, drawn yet or not.
  const shownIds = useListItems(list).items.flatMap((item) =>
    item.type === "task" ? [item.task.id] : []
  );
  const isAllSelected =
    shownIds.length > 0 && shownIds.every((id) => selected?.has(id));

  const rowShowingButtons = React.useRef<SwipeableMethods | null>(null);
  function showRowButtons(row: SwipeableMethods) {
    if (rowShowingButtons.current !== row) {
      rowShowingButtons.current?.close();
    }
    rowShowingButtons.current = row;
  }

  function setIsCompleting(id: string, isCompleting: boolean) {
    setCompleting((current) => {
      const next = new Set(current);
      if (isCompleting) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  /**
   * Shows the notice that offers to undo completing `tasks`. Returns what
   * hides it again, unless a later completion has replaced it by then.
   */
  function offerUndo(tasks: TaskSelectDecoded[]) {
    const notice = {
      ids: tasks.map(({ id }) => id),
      message:
        tasks.length === 1
          ? `Completed “${tasks[0]?.title}”`
          : `Completed ${tasks.length} tasks`,
    };
    const hideNotice = () =>
      setCompleted((current) => (current === notice ? null : current));
    setCompleted(notice);
    AccessibilityInfo.announceForAccessibility(
      `${notice.message}. Undo is above the tab bar.`
    );
    // VoiceOver needs longer than 4 seconds to read this and reach Undo.
    AccessibilityInfo.isScreenReaderEnabled().then((isScreenReaderOn) =>
      setTimeout(hideNotice, isScreenReaderOn ? 20_000 : 4000)
    );
    return hideNotice;
  }

  /** Writes `tasks` as done, each its own write. */
  function writeDone(tasks: TaskSelectDecoded[], hideNotice: () => void) {
    for (const task of tasks) {
      beats.current.delete(task.id);
      updateAndWait({ id: task.id, scope: "this", task: { status: "done" } })
        // `notifyError` has shown the failure, and the task is to-do again.
        .catch(hideNotice)
        .finally(() => setIsCompleting(task.id, false));
    }
  }

  /** Stops a completion still in its beat. False when `id` has none. */
  function cancelBeat(id: string) {
    const beat = beats.current.get(id);
    if (!beat) {
      return false;
    }
    clearTimeout(beat);
    beats.current.delete(id);
    setIsCompleting(id, false);
    return true;
  }

  function markTodo(id: string) {
    setIsCompleting(id, false);
    update({ id, scope: "this", task: { status: "todo" } });
  }

  function reorder(id: string, sortKey: string) {
    rowShowingButtons.current?.close();
    update({ id, scope: "this", task: { sortKey } });
  }

  // Outside `actions`: a callback that reaches into `actions` (as `onSchedule`
  // would) has the compiler build it again on every render, and every row too.
  function moveTo(
    task: TaskSelectDecoded,
    startDate: Temporal.PlainDate | null
  ) {
    update({
      id: task.id,
      scope: "this",
      task: startDate ? { startDate } : { startDate: null, startTime: null },
    });
  }

  const actions: TaskRowActions = {
    onDelete: (task) =>
      askDeleteTask(task, (scope) => remove({ id: task.id, scope })),
    onMoveTo: moveTo,
    onSelect: (task) => {
      rowShowingButtons.current?.close();
      setSelected((current) => {
        const next = new Set(current);
        if (!next.delete(task.id)) {
          next.add(task.id);
        }
        return next;
      });
    },
    onToggleDone: (task) => {
      if (cancelBeat(task.id)) {
        // Tapped again within the beat: it was never written.
        setCompleted(null);
      } else if (task.status === "done") {
        markTodo(task.id);
      } else {
        // Undo shows with the check; the row leaves after the beat.
        const hideNotice = offerUndo([task]);
        setIsCompleting(task.id, true);
        beats.current.set(
          task.id,
          setTimeout(() => writeDone([task], hideNotice), COMPLETE_BEAT_MS)
        );
      }
    },
  };

  // The bar works out `isOnAll`: a function here that its props call during
  // render has the compiler build `actions` again on every render.
  function tagSelected(tagId: string, isOnAll: boolean) {
    setSelected(null);
    for (const task of selectedTasks) {
      const others = task.tags.flatMap((tag) =>
        tag.id === tagId ? [] : [tag.id]
      );
      // A task that has the tag already, when adding, is left alone.
      if (isOnAll || others.length === task.tags.length) {
        update({
          id: task.id,
          scope: "this",
          task: { tagIds: isOnAll ? others : [...others, tagId] },
        });
      }
    }
  }

  function deleteSelected() {
    const count = selectedTasks.length;
    Alert.alert(
      count === 1 ? "Delete 1 task?" : `Delete ${count} tasks?`,
      selectedTasks.some((task) => task.seriesMasterId)
        ? "This can't be undone. A repeating task loses this occurrence only."
        : "This can't be undone.",
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => {
            setSelected(null);
            for (const task of selectedTasks) {
              remove({ id: task.id, scope: "this" });
            }
          },
          style: "destructive",
          text: "Delete",
        },
      ]
    );
  }

  return (
    <>
      {selected ? (
        <Stack.Screen
          options={{
            headerTitle:
              selectedTasks.length === 0
                ? "Select Tasks"
                : `${selectedTasks.length} Selected`,
          }}
        />
      ) : (
        <TabTitle>Tasks</TabTitle>
      )}

      {/* First, so the tab bar shrinks as this scrolls. */}
      <Animated.ScrollView
        contentContainerStyle={{
          paddingBottom: 24 + (completed ? COMPLETED_NOTICE_HEIGHT : 0),
        }}
        contentInsetAdjustmentBehavior="automatic"
        onScroll={({ nativeEvent: scroll }) => {
          const height = scroll.contentSize.height;
          const toEnd =
            height - scroll.contentOffset.y - scroll.layoutMeasurement.height;
          // Once for each height: a list with no more rows doesn't grow.
          if (
            toEnd < scroll.layoutMeasurement.height &&
            height !== grewAt.current
          ) {
            grewAt.current = height;
            setMoreRows((rows) => rows + KEPT_ROWS);
          }
        }}
        onScrollBeginDrag={() => rowShowingButtons.current?.close()}
        ref={scrollRef}
        refreshControl={
          <RefreshControl
            onRefresh={handleRefresh}
            refreshing={isRefreshing}
            tintColor={refreshTint}
          />
        }
        removeClippedSubviews
        scrollEventThrottle={100}
        scrollToOverflowEnabled
      >
        <ListChips
          list={list}
          onBottom={setListTop}
          onPick={(next) => {
            rowShowingButtons.current?.close();
            grewAt.current = 0;
            setMoreRows(0);
            setPicked(next);
            setPressedList(null);
          }}
          onStage={setPressedList}
          swap={swap}
          tags={tags}
        />
        {lists.map((each, index) => {
          const isShown = each === list;
          let rows = 0;
          if (isShown) {
            rows = KEPT_ROWS + moreRows;
          } else if (index + lists.length < drawnLists) {
            rows = KEPT_ROWS;
          } else if (index < drawnLists) {
            rows = FIRST_ROWS;
          }
          return (
            <TaskList
              actions={actions}
              completing={completing}
              isShown={isShown}
              key={each}
              list={each}
              listTop={pressedList === each ? listTop : null}
              onReorder={reorder}
              onShowButtons={showRowButtons}
              rows={rows}
              scroll={rowScroll}
              selected={selected}
              swap={swap}
            />
          );
        })}
      </Animated.ScrollView>

      <TaskComposer list={list} onShowList={setPicked} ref={composer} />

      {completed ? (
        <CompletedNotice
          message={completed.message}
          onUndo={() => {
            setCompleted(null);
            for (const id of completed.ids) {
              if (!cancelBeat(id)) {
                markTodo(id);
              }
            }
          }}
        />
      ) : null}

      {selected ? (
        <>
          {/* Where iOS's Mail and Photos have them, and in the same glass
              as the bar's other buttons. */}
          <Stack.Toolbar placement="left">
            <Stack.Toolbar.Button
              disabled={shownIds.length === 0}
              onPress={() =>
                setSelected((current) => {
                  const next = new Set(current);
                  for (const id of shownIds) {
                    if (isAllSelected) {
                      next.delete(id);
                    } else {
                      next.add(id);
                    }
                  }
                  return next;
                })
              }
              style={BAR_BUTTON_FONT}
            >
              {isAllSelected ? "Deselect All" : "Select All"}
            </Stack.Toolbar.Button>
          </Stack.Toolbar>
          <Stack.Toolbar placement="right">
            <Stack.Toolbar.Button
              onPress={() => setSelected(null)}
              style={BAR_BUTTON_FONT}
            >
              Done
            </Stack.Toolbar.Button>
          </Stack.Toolbar>
          <SelectionBar
            canComplete={selectedTodo.length > 0}
            onComplete={() => {
              setSelected(null);
              writeDone(selectedTodo, offerUndo(selectedTodo));
            }}
            onDelete={deleteSelected}
            onPickDate={() => router.push("/pick-date")}
            onSchedule={(date) => {
              setSelected(null);
              for (const task of selectedTasks) {
                moveTo(task, date);
              }
            }}
            onTag={tagSelected}
            tags={tags}
            tasks={selectedTasks}
            today={today}
          />
        </>
      ) : (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Menu accessibilityLabel="More" icon="ellipsis">
            <Stack.Toolbar.MenuAction
              icon="checklist"
              onPress={() => {
                rowShowingButtons.current?.close();
                setSelected(new Set());
              }}
            >
              Select
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.Menu icon="tag" title="Tags">
              <Stack.Toolbar.MenuAction
                icon="plus"
                onPress={() => router.push("/tag/new")}
              >
                New tag
              </Stack.Toolbar.MenuAction>
              <Stack.Toolbar.Menu inline title="Edit">
                {tags.map((tag) => (
                  <Stack.Toolbar.MenuAction
                    key={tag.id}
                    onPress={() => router.push(`/tag/${tag.id}`)}
                  >
                    {tag.name}
                  </Stack.Toolbar.MenuAction>
                ))}
              </Stack.Toolbar.Menu>
            </Stack.Toolbar.Menu>
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Button
            accessibilityLabel="New task"
            icon="plus"
            onPress={() => composer.current?.open()}
          />
        </Stack.Toolbar>
      )}
    </>
  );
}
