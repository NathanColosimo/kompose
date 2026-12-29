import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type { Task } from "@kompose/api/routers/task/contract";
import { changesForDay } from "@kompose/api/routers/task/presentation";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { hasFailedToLoad } from "@kompose/state/failed-queries";
import { useTagTaskSections } from "@kompose/state/hooks/use-tag-task-sections";
import { useTags } from "@kompose/state/hooks/use-tags";
import type { TaskSections } from "@kompose/state/hooks/use-task-sections";
import { useTaskSections } from "@kompose/state/hooks/use-task-sections";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { searchTasks } from "@kompose/state/task-search";
import {
  formatDayLabel,
  getSystemTimeZone,
} from "@kompose/state/temporal-utils";
import { upcomingDays } from "@kompose/state/upcoming-tasks";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue } from "jotai";
import React from "react";
import type { LayoutChangeEvent, ScrollViewInstance } from "react-native";
import { Alert, RefreshControl, ScrollView, View } from "react-native";
import { GestureDetector, useTapGesture } from "react-native-gesture-handler";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Temporal } from "temporal-polyfill";
import { FormChip } from "@/components/form/form";
import { ListTitle, TabTitle } from "@/components/tab-title";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { tagIconMap } from "@/components/tags/tag-icon-map";
import { newTaskFromLink } from "@/components/tasks/new-task-link";
import { pickedListAtom, taskSearchAtom } from "@/components/tasks/picked-list";
import { SelectionBar } from "@/components/tasks/selection-bar";
import type { TaskComposerHandle } from "@/components/tasks/task-composer";
import { TaskComposer } from "@/components/tasks/task-composer";
import type { TaskRowActions } from "@/components/tasks/task-row";
import { ROW_LEAVES, ROW_MOVES, TaskRow } from "@/components/tasks/task-row";
import { TaskSectionHeading } from "@/components/tasks/task-section-heading";
import { useSelectedTasks } from "@/components/tasks/task-selection";
import { useTaskTicks } from "@/components/tasks/use-task-ticks";
import { Icon } from "@/components/ui/icon";
import { LoadFailed } from "@/components/ui/load-failed";
import { NoResults } from "@/components/ui/no-results";
import { SearchHeader } from "@/components/ui/search-header";
import { Text } from "@/components/ui/text";
import { UNDO_NOTICE_HEIGHT } from "@/components/ui/undo-notice";
import { listName } from "@/components/workspace/list-rail";
import { useShortcuts } from "@/components/workspace/shortcuts";
import {
  SidebarCarry,
  sidebarDraggingAtom,
} from "@/components/workspace/sidebar-tray";
import { useWorkspacePane } from "@/components/workspace/workspace";
import { useColor } from "@/hooks/use-color";
import { useWorkspaceRole } from "@/lib/layout";
import { useAskDeleteTask } from "@/lib/scope-alert";
import { BAR_BUTTON_FONT } from "@/lib/stack-options";
import { plural } from "@/lib/time-format";
import { cn } from "@/lib/utils";

interface TaskSection {
  data: Task[];
  title: string;
  tone?: "overdue";
}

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
  onLayout,
  onPick,
  onStage,
  swap,
}: {
  children: React.ReactElement;
  id: string;
  onLayout: (event: LayoutChangeEvent) => void;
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
  // Inside the detector each chip reports x = 0. Measure in the scroll row.
  return (
    <View onLayout={onLayout}>
      <GestureDetector gesture={tap}>{children}</GestureDetector>
    </View>
  );
}

type TaskListItem =
  | { count: number; title: string; tone?: "overdue"; type: "header" }
  | { type: "task"; task: Task };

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
      items.push({ task, type: "task" });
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
    const right = chip.x + chip.width;
    if (chip.x < x) {
      scroll.current?.scrollTo({
        animated,
        x: Math.max(chip.x - CHIP_EDGE, 0),
      });
    } else if (right > x + width) {
      scroll.current?.scrollTo({ animated, x: right + CHIP_EDGE - width });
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
      <ChipTap
        id={id}
        onLayout={chipLayout(id)}
        onPick={onPick}
        onStage={onStage}
        swap={swap}
      >
        <FormChip active={list === id} onPress={() => onPick(id)}>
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
            onLayout={chipLayout(tag.id)}
            onPick={onPick}
            onStage={onStage}
            swap={swap}
          >
            <FormChip
              accessibilityLabel={tag.name}
              active={active}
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
                <TagGlyph size={15} tag={tag} />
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
  limit,
  onShowButtons,
  search,
  selected,
  today,
}: {
  actions: TaskRowActions;
  completing: ReadonlySet<string>;
  hiddenTagId: string | null;
  isShown: boolean;
  items: TaskListItem[];
  /** How many of `items` to draw. */
  limit: number;
  onShowButtons: (row: SwipeableMethods) => void;
  search: string;
  selected: ReadonlySet<string> | null;
  today: Temporal.PlainDate;
}) {
  const timeZone = getSystemTimeZone();
  // Only the list on screen animates: a hidden row that kept its exit
  // would fade out over the list that replaces it. Search results don't:
  // each letter typed replaces them, and the rows a query dropped faded
  // out over the new results, or over "No results".
  const animates = isShown && !search;
  const moves = animates ? ROW_MOVES : undefined;
  const leaves = animates ? ROW_LEAVES : undefined;
  // The list the app opens with builds them right after its first draw. A list
  // built out of sight leaves them to a touch: there can be hundreds of rows.
  const [isFirst] = React.useState(isShown);
  const hasButtons = React.useDeferredValue(isFirst, false);
  const row = (task: Task) => (
    <TaskRow
      actions={actions}
      completing={completing.has(task.id)}
      hasButtons={hasButtons}
      hiddenTagId={hiddenTagId}
      onShowButtons={onShowButtons}
      search={search}
      selected={selected ? selected.has(task.id) : null}
      task={task}
      timeZone={timeZone}
      today={today}
    />
  );
  const inSidebar = useWorkspaceRole() === "sidebar";
  return (
    <>
      {items.slice(0, limit).map((item) =>
        item.type === "header" ? (
          <TaskSectionHeading
            count={item.count}
            exiting={leaves}
            key={`header-${item.title}`}
            layout={moves}
            title={item.title}
            tone={item.tone}
          />
        ) : (
          <Animated.View exiting={leaves} key={item.task.id} layout={moves}>
            {inSidebar ? (
              <SidebarCarry task={item.task}>{row(item.task)}</SidebarCarry>
            ) : (
              row(item.task)
            )}
          </Animated.View>
        )
      )}
    </>
  );
}

interface ListData {
  failed: boolean;
  isLoading: boolean;
  sections: TaskSections;
  tasks: Task[];
  today: Temporal.PlainDate;
}

function useListItems(
  list: string | null,
  search: string,
  { failed, isLoading, sections, tasks, today }: ListData
) {
  const isTag = !(list === "inbox" || list === "today" || list === "upcoming");
  const hiddenTagId = isTag && !search ? list : null;
  const tagged = useTagTaskSections(hiddenTagId);
  if (list === null) {
    return { empty: null, hiddenTagId, items: [], search, today };
  }
  const { inboxTasks, overdueTasks, plannedTasks, unplannedTasks, doneTasks } =
    sections;

  let items: TaskListItem[];
  let empty: React.ReactElement;
  if (search) {
    const found = searchTasks(tasks, search);
    items = buildSectionItems([
      { data: found.todo, title: "To do" },
      { data: found.done, title: "Done" },
    ]);
    empty = <NoResults message={`No tasks match “${search}”`} />;
  } else if (isTag) {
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
      { data: unplannedTasks, title: "Unplanned" },
      { data: plannedTasks, title: "Planned" },
      { data: doneTasks, title: "Done" },
    ]);
    empty = <EmptyMessage>Nothing planned for today.</EmptyMessage>;
  } else if (list === "upcoming") {
    items = buildSectionItems(
      upcomingDays(tasks, today).map(({ date, tasks: dayTasks }) => ({
        data: dayTasks,
        title: formatDayLabel(date, today),
      }))
    );
    empty = <EmptyMessage>Nothing planned or due after today.</EmptyMessage>;
  } else {
    items = inboxTasks.map((task) => ({ task, type: "task" }));
    empty = (
      <EmptyMessage>Your inbox is empty. Tap + to add a task.</EmptyMessage>
    );
  }
  if (failed) {
    empty = <LoadFailed tasks />;
  } else if (isLoading) {
    empty = <EmptyMessage>Loading tasks…</EmptyMessage>;
  }
  return { empty, hiddenTagId, items, search, today };
}

function useActiveList(list: string, search: string, data: ListData) {
  const { selected, selectedTasks, setSelected } = useSelectedTasks(data.tasks);
  // The mounted lists build their own rows. Only search and Select All need
  // the full list here, including the rows that haven't been drawn yet.
  const active = useListItems(search || selected ? list : null, search, data);
  const shownIds = selected
    ? active.items.flatMap((item) =>
        item.type === "task" ? [item.task.id] : []
      )
    : [];
  const isAllSelected =
    shownIds.length > 0 && shownIds.every((id) => selected?.has(id));
  const selectAllShown = () =>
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
    });
  return {
    active,
    isAllSelected,
    onToggleAll: shownIds.length === 0 ? null : selectAllShown,
    selected,
    selectedTasks,
    setSelected,
  };
}

interface TaskListProps {
  actions: TaskRowActions;
  completing: ReadonlySet<string>;
  isShown: boolean;
  /** "inbox", "today", "upcoming", or a tag's ID. */
  list: string;
  /** Where the lists start, while a finger is on this list's chip; else null. */
  listTop: number | null;
  onShowButtons: (row: SwipeableMethods) => void;
  rows: number;
  /** Null when not selecting. */
  selected: ReadonlySet<string> | null;
  /** The list a chip's tap is showing, ahead of React (`ChipTap`). */
  swap: SharedValue<string | null>;
}

function TaskList({
  data,
  itemCountRef,
  ...props
}: TaskListProps & { data: ListData; itemCountRef: React.RefObject<number> }) {
  const content = useListItems(props.list, "", data);
  // Let the shared scroll view page the visible list without building it twice.
  React.useLayoutEffect(() => {
    if (props.isShown) {
      itemCountRef.current = content.items.length;
    }
  }, [content.items.length, itemCountRef, props.isShown]);
  return <TaskListBody {...props} content={content} />;
}

function TaskListBody({
  actions,
  completing,
  content: { empty, hiddenTagId, items, search, today },
  isShown,
  list,
  listTop,
  onShowButtons,
  rows,
  selected,
  swap,
}: TaskListProps & { content: ReturnType<typeof useListItems> }) {
  const laterItems = React.useDeferredValue(items);
  const laterRows = React.useDeferredValue(rows);
  const laterSelected = React.useDeferredValue(selected);
  const laterCompleting = React.useDeferredValue(completing);
  const source = isShown ? items : laterItems;

  const waiting = listTop === null ? OFF_SCREEN : staged(listTop);
  const isStaged = listTop !== null;
  const swapStyle = useAnimatedStyle(() => {
    const to = swap.get();
    if (to === null) {
      return { opacity: isStaged && !isShown ? 0 : 1 };
    }
    return { opacity: to === list ? 1 : 0 };
  });

  return (
    <Animated.View
      accessibilityElementsHidden={!isShown}
      // Without it React Native drops the view while it has no style, and
      // showing or hiding the list moves every row to another parent.
      collapsable={false}
      pointerEvents={isShown ? "auto" : "none"}
      style={[isShown ? undefined : waiting, swapStyle]}
    >
      {source.length === 0 ? (
        empty
      ) : (
        <TaskRows
          actions={actions}
          completing={isShown ? completing : laterCompleting}
          hiddenTagId={hiddenTagId}
          isShown={isShown}
          items={source}
          limit={isShown ? Math.max(laterRows, FIRST_ROWS) : laterRows}
          onShowButtons={onShowButtons}
          search={search}
          selected={isShown ? selected : laterSelected}
          today={today}
        />
      )}
    </Animated.View>
  );
}

function TasksHeader({
  isAllSelected,
  isSearchOpen,
  listTitle,
  onDoneSelecting,
  onNewTask,
  onOpenSearch,
  onSelect,
  onToggleAll,
  selectedCount,
  tags,
}: {
  isAllSelected: boolean;
  isSearchOpen: boolean;
  listTitle: string;
  onDoneSelecting: () => void;
  onNewTask: () => void;
  onOpenSearch: () => void;
  onSelect: () => void;
  /** Null while no task is shown. */
  onToggleAll: (() => void) | null;
  /** Null when not selecting. */
  selectedCount: number | null;
  tags: TagSelect[];
}) {
  const router = useRouter();
  const pane = useWorkspacePane();
  const buttonsSettled = pane?.buttonsSettled !== false;
  // The sidebar's rail names no list, so its title does.
  const title = pane?.role === "sidebar" ? listTitle : "Tasks";
  if (isSearchOpen) {
    return (
      <SearchHeader
        closesEmpty
        label="Search tasks"
        textAtom={taskSearchAtom}
      />
    );
  }
  if (selectedCount !== null) {
    return (
      <>
        <Stack.Screen
          options={{
            headerTitle:
              selectedCount === 0
                ? "Select Tasks"
                : `${selectedCount} Selected`,
          }}
        />
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button
            disabled={onToggleAll === null}
            onPress={() => onToggleAll?.()}
            style={BAR_BUTTON_FONT}
          >
            {isAllSelected ? "Deselect All" : "Select All"}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            onPress={onDoneSelecting}
            style={BAR_BUTTON_FONT}
          >
            Done
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      </>
    );
  }
  // A redrawn workspace's buttons wait for the window (`useButtonsSettled`).
  if (!buttonsSettled) {
    return <TabTitle>{title}</TabTitle>;
  }
  return (
    <>
      <TabTitle>{title}</TabTitle>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu accessibilityLabel="More" icon="ellipsis">
          <Stack.Toolbar.MenuAction icon="checklist" onPress={onSelect}>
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
          onPress={onNewTask}
        />
        <Stack.Toolbar.Button
          accessibilityLabel="Search tasks"
          icon="magnifyingglass"
          onPress={onOpenSearch}
        />
      </Stack.Toolbar>
    </>
  );
}

export default function TasksScreen() {
  const refreshTint = useColor("refreshTint");
  const timeZone = getSystemTimeZone();
  const today = useAtomValue(todayPlainDateAtom);
  const router = useRouter();

  const { sections, tasksQuery } = useTaskSections();
  const { deleteTask, updateTask, updateTaskOrAsk } = useTaskMutations();
  // A mutation is a new object on every render; its `mutate` is not, and
  // every row is drawn again when what it calls changes.
  const { mutate: update } = updateTask;
  const { mutate: remove } = deleteTask;

  const { tagsQuery } = useTags();
  const tags = tagsQuery.data ?? [];

  const lists = ["inbox", "today", "upcoming", ...tags.map((tag) => tag.id)];
  const [picked, setPicked] = useAtom(pickedListAtom);
  const [pressedList, setPressedList] = React.useState<string | null>(null);
  const [listTop, setListTop] = React.useState(0);
  const swap = useSharedValue<string | null>(null);
  // A tag deleted while its list is open leaves the inbox on screen.
  const list = lists.includes(picked) ? picked : "inbox";
  const scrollRef = React.useRef<ScrollViewInstance>(null);
  const headerHeight = useHeaderHeight();
  const grewAt = React.useRef(0);
  const itemCountRef = React.useRef(0);
  const committedList = React.useRef(list);
  const pane = useWorkspacePane();
  const inSidebar = pane?.role === "sidebar";
  React.useLayoutEffect(() => {
    if (committedList.current !== list) {
      committedList.current = list;
      grewAt.current = 0;
      swap.set(null);
      // The rail stays in reach as a list scrolls: the next one opened as far
      // down, with its name out of sight.
      if (inSidebar) {
        scrollRef.current?.scrollTo({ animated: false, y: -headerHeight });
      }
    }
  });
  const [grown, setGrown] = React.useState({ list, rows: 0 });
  // Another list, picked here or in the workspace's rail, starts with none.
  const moreRows = grown.list === list ? grown.rows : 0;
  // The hidden lists are built one per idle callback, in two rounds:
  // `FIRST_ROWS` each, then the rest of `KEPT_ROWS`.
  const [drawnLists, setDrawnLists] = React.useState(0);
  const isLoaded = tasksQuery.data !== undefined;
  // In a workspace drawn as the window resizes, not until its buttons have
  // settled: React drew the lists one after another first, and the buttons
  // came 300 to 500 ms later.
  const isWaiting = pane?.buttonsSettled === false;
  const listTitle = listName(list, tags);
  // The sidebar holds still while something is carried.
  const isDragging = useAtomValue(sidebarDraggingAtom);
  React.useEffect(() => {
    if (!isLoaded || isWaiting || drawnLists >= 2 * lists.length) {
      return;
    }
    const idle = requestIdleCallback(() =>
      React.startTransition(() => setDrawnLists(drawnLists + 1))
    );
    return () => cancelIdleCallback(idle);
  }, [drawnLists, isLoaded, isWaiting, lists.length]);

  const [searchText, setSearchText] = useAtom(taskSearchAtom);
  const isSearchOpen = searchText !== null;
  const search = searchText?.trim() ?? "";
  const composer = React.useRef<TaskComposerHandle>(null);
  useShortcuts({
    // The command bar's Create task: a link to this tab drew the list
    // again in the inspector.
    "new-task": () => {
      if (pane && !pane.sidebarShown) {
        pane.toggleSidebar();
      }
      composer.current?.open();
    },
  });

  // A widget's link. Its params are cleared once read, so it works again.
  const link = useLocalSearchParams<{
    compose?: string;
    start?: string;
    tag?: string;
    view?: string;
  }>();
  const isLinkReady =
    Boolean(link.compose || link.view) && !(link.tag && tagsQuery.isPending);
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
    // Hidden, the sidebar would take the link out of sight.
    if (pane && !pane.sidebarShown) {
      pane.toggleSidebar();
    }
    if (link.view === "today") {
      setSearchText(null);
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
    pane,
    router,
    setPicked,
    setSearchText,
    tagsQuery.data,
    timeZone,
  ]);

  const [isRefreshing, setIsRefreshing] = React.useState(false);

  function handleRefresh() {
    setIsRefreshing(true);
    Promise.all([tasksQuery.refetch(), tagsQuery.refetch()]).finally(() => {
      setIsRefreshing(false);
    });
  }

  const {
    completeAll,
    completing,
    isNoticeShown,
    markWorked,
    toggleDone,
    undoNotice,
  } = useTaskTicks();
  const askDeleteTask = useAskDeleteTask();

  const data = {
    failed: hasFailedToLoad(tasksQuery),
    isLoading: tasksQuery.isLoading,
    sections,
    tasks: tasksQuery.data ?? [],
    today,
  };
  const {
    active,
    isAllSelected,
    onToggleAll,
    selected,
    selectedTasks,
    setSelected,
  } = useActiveList(list, search, data);
  const selectedTodo = selectedTasks.filter((task) => task.status !== "done");

  const rowShowingButtons = React.useRef<SwipeableMethods | null>(null);
  function showRowButtons(row: SwipeableMethods) {
    if (rowShowingButtons.current !== row) {
      rowShowingButtons.current?.close();
    }
    rowShowingButtons.current = row;
  }

  // Outside `actions`: a callback that reaches into `actions` (as `onSchedule`
  // would) has the compiler build it again on every render, and every row too.
  function moveTo(
    task: Task,
    startDate: Temporal.PlainDate | null,
    // A parent's new day can leave subtasks outside it, which asks first.
    send = updateTaskOrAsk
  ) {
    send({
      id: task.id,
      scope: "this",
      task: changesForDay(task, startDate, timeZone),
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
    onToggleDone: toggleDone,
    onWorked: markWorked,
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
      `Delete ${plural(count, "task")}?`,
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
      {/* First, so the tab bar shrinks as this scrolls. */}
      <ScrollView
        automaticallyAdjustKeyboardInsets={isSearchOpen}
        contentContainerStyle={{
          paddingBottom: 24 + (isNoticeShown ? UNDO_NOTICE_HEIGHT : 0),
        }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        onScroll={({ nativeEvent: scroll }) => {
          const height = scroll.contentSize.height;
          const itemCount = search ? active.items.length : itemCountRef.current;
          const toEnd =
            height - scroll.contentOffset.y - scroll.layoutMeasurement.height;
          // Scroll events can repeat the old height until the deferred rows draw.
          if (
            toEnd < scroll.layoutMeasurement.height &&
            KEPT_ROWS + moreRows < itemCount &&
            height !== grewAt.current
          ) {
            grewAt.current = height;
            setGrown({ list, rows: moreRows + KEPT_ROWS });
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
        scrollEnabled={!isDragging}
        scrollEventThrottle={100}
      >
        {search ? null : <ListTitle>{listTitle}</ListTitle>}
        {search || inSidebar ? null : (
          <ListChips
            list={list}
            onBottom={setListTop}
            onPick={(next) => {
              rowShowingButtons.current?.close();
              grewAt.current = 0;
              setGrown({ list: next, rows: 0 });
              setPicked(next);
              setPressedList(null);
            }}
            onStage={setPressedList}
            swap={swap}
            tags={tags}
          />
        )}
        {search && active.items.length > 0 ? (
          <TaskListBody
            actions={actions}
            completing={completing}
            content={active}
            isShown
            list={list}
            listTop={null}
            onShowButtons={showRowButtons}
            rows={KEPT_ROWS + moreRows}
            selected={selected}
            swap={swap}
          />
        ) : null}
        {lists.map((each, index) => {
          const isShown = !search && each === list;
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
              data={data}
              isShown={isShown}
              itemCountRef={itemCountRef}
              key={each}
              list={each}
              listTop={pressedList === each ? listTop : null}
              onShowButtons={showRowButtons}
              rows={rows}
              selected={selected}
              swap={swap}
            />
          );
        })}
      </ScrollView>

      {/* The last matches can still be scrolled under the bar as they leave. */}
      {Boolean(search) && active.items.length === 0 && (
        <View className="absolute inset-0" pointerEvents="box-none">
          {active.empty}
        </View>
      )}

      <TaskComposer
        list={list}
        onShowList={(next) => {
          setPicked(next);
          setSearchText(null);
        }}
        ref={composer}
      />

      {undoNotice}

      <TasksHeader
        isAllSelected={isAllSelected}
        isSearchOpen={isSearchOpen}
        listTitle={listTitle}
        onDoneSelecting={() => setSelected(null)}
        onNewTask={() => composer.current?.open()}
        onOpenSearch={() => setSearchText("")}
        onSelect={() => {
          rowShowingButtons.current?.close();
          setSelected(new Set());
        }}
        onToggleAll={onToggleAll}
        selectedCount={selected ? selectedTasks.length : null}
        tags={tags}
      />
      {selected ? (
        <SelectionBar
          canComplete={selectedTodo.length > 0}
          onComplete={() => {
            setSelected(null);
            completeAll(selectedTodo);
          }}
          onDelete={deleteSelected}
          onPickDate={() => router.push("/pick-date")}
          onSchedule={(date) => {
            setSelected(null);
            // One question can wait at a time, so tasks moved together
            // don't ask: the server refuses a parent it would have asked for.
            for (const task of selectedTasks) {
              moveTo(task, date, update);
            }
          }}
          onTag={tagSelected}
          tags={tags}
          tasks={selectedTasks}
          today={today}
        />
      ) : null}
    </>
  );
}
