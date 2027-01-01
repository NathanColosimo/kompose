import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type { Task } from "@kompose/api/routers/task/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { isOfflineAtom } from "@kompose/state/connection";
import { hasFailedToLoad } from "@kompose/state/failed-queries";
import { useTagTaskSections } from "@kompose/state/hooks/use-tag-task-sections";
import { useTags } from "@kompose/state/hooks/use-tags";
import type { TaskSections } from "@kompose/state/hooks/use-task-sections";
import { useTaskSections } from "@kompose/state/hooks/use-task-sections";
import { searchTasks } from "@kompose/state/task-search";
import {
  formatDayLabel,
  getSystemTimeZone,
} from "@kompose/state/temporal-utils";
import { upcomingDays } from "@kompose/state/upcoming-tasks";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import React from "react";
import type { ScrollViewInstance } from "react-native";
import {
  Alert,
  Platform,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { LayoutAnimationConfig } from "react-native-reanimated";
import { Temporal } from "temporal-polyfill";
import { FormChip } from "@/components/form/form";
import { ListTitle, TabTitle } from "@/components/tab-title";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { tagIconMap } from "@/components/tags/tag-icon-map";
import { newTaskFromLink } from "@/components/tasks/new-task-link";
import {
  BASE_LISTS,
  LIST_NAMES,
  pickedListAtom,
  pressedListAtom,
  selectedList,
  showListAtom,
  taskSearchAtom,
} from "@/components/tasks/picked-list";
import { SelectionBar } from "@/components/tasks/selection-bar";
import type { TaskComposerHandle } from "@/components/tasks/task-composer";
import { TaskComposer } from "@/components/tasks/task-composer";
import type {
  TaskListItem,
  TaskRowsProps,
} from "@/components/tasks/task-list-rows";
import {
  buildSectionItems,
  TaskRows,
  tagListItems,
  useRowButtons,
  useTaskListActions,
} from "@/components/tasks/task-list-rows";
import type { TaskRowActions } from "@/components/tasks/task-row";
import { useSelectedTasks } from "@/components/tasks/task-selection";
import { useTaskTicks } from "@/components/tasks/use-task-ticks";
import { Icon } from "@/components/ui/icon";
import { LoadFailed } from "@/components/ui/load-failed";
import { NoResults } from "@/components/ui/no-results";
import { SearchHeader } from "@/components/ui/search-header";
import { Text } from "@/components/ui/text";
import { UNDO_NOTICE_HEIGHT } from "@/components/ui/undo-notice";
import { useShortcuts } from "@/components/workspace/shortcuts";
import {
  SidebarCarry,
  sidebarDraggingAtom,
} from "@/components/workspace/sidebar-tray";
import { useWorkspacePane } from "@/components/workspace/workspace";
import { useColor } from "@/hooks/use-color";
import { BAR_ICONS } from "@/lib/bar-icons";
import { useWorkspaceRole } from "@/lib/layout";
import { BAR_BUTTON_FONT } from "@/lib/stack-options";
import { plural } from "@/lib/time-format";
import { cn } from "@/lib/utils";

const KEPT_ROWS = 30;
/** A screenful. */
const FIRST_ROWS = 20;

// Beside the screen, where `removeClippedSubviews` takes a hidden list's rows
// out of the window but keeps them built (`display: none` takes them down).
const OFF_SCREEN = {
  left: "200%",
  position: "absolute",
  top: 0,
  width: "100%",
} as const;
/** Back in the window, unseen: bringing the rows back takes 20 ms. */
const UNDER_FINGER = { ...OFF_SCREEN, left: 0, opacity: 0 } as const;

const CHIP_EDGE = 16;

function ListChips({
  list,
  onPick,
  tags,
}: {
  list: string;
  onPick: (list: string) => void;
  tags: TagSelect[];
}) {
  const setPressed = useSetAtom(pressedListAtom);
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

  return (
    <ScrollView
      // iOS has no tablist trait; "tabbar" makes VoiceOver say "tab, 1 of 3".
      accessibilityRole="tabbar"
      contentContainerClassName="gap-2 px-4 pt-1 pb-2"
      horizontal
      onLayout={({ nativeEvent: { layout } }) => {
        shown.current.width = layout.width;
        reveal(list, false);
      }}
      onScroll={({ nativeEvent: { contentOffset } }) => {
        shown.current.x = contentOffset.x;
      }}
      ref={scroll}
      scrollEventThrottle={16}
      showsHorizontalScrollIndicator={false}
    >
      {[...BASE_LISTS.map((id) => ({ id, name: LIST_NAMES[id] })), ...tags].map(
        (each) => {
          const active = each.id === list;
          return (
            <FormChip
              accessibilityLabel={each.name}
              active={active}
              key={each.id}
              // Its place, kept; the active one's moving (a tag added before it) shows it.
              onLayout={({ nativeEvent: { layout } }) => {
                chips.current.set(each.id, layout);
                if (active) {
                  reveal(each.id, false);
                }
              }}
              onPress={() => onPick(each.id)}
              // After the chip has dimmed.
              onPressIn={() => React.startTransition(() => setPressed(each.id))}
              onPressOut={() => setPressed(null)}
            >
              {"color" in each && !active ? (
                <TagGlyph size={15} tag={each} />
              ) : null}
              {"color" in each && active ? (
                // The tag's own ink is too dark to see on the dark chip.
                <Icon
                  as={tagIconMap[each.icon]}
                  className="text-background"
                  size={15}
                />
              ) : null}
              <Text className={cn("text-[15px]", active && "text-background")}>
                {each.name}
              </Text>
            </FormChip>
          );
        }
      )}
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

function TabRows({
  isShown,
  limit,
  ...props
}: TaskRowsProps & { isShown: boolean }) {
  const inSidebar = useWorkspaceRole() === "sidebar";
  // The list the app opens with builds them right after its first draw. A list
  // built out of sight leaves them to a touch: there can be hundreds of rows.
  const [isFirst] = React.useState(isShown);
  const hasButtons = React.useDeferredValue(isFirst, false);
  // A screenful first, the rest right after.
  const drawnRows = React.useDeferredValue(limit, FIRST_ROWS);
  // Only the list on screen animates: a hidden row that kept its exit
  // would fade out over the list that replaces it. Search results don't:
  // each letter typed replaces them, and the rows a query dropped faded
  // out over the new results, or over "No results".
  return (
    <TaskRows
      {...props}
      animates={isShown && !props.search}
      hasButtons={hasButtons}
      limit={drawnRows}
      Wrapper={inSidebar ? SidebarCarry : undefined}
    />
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
  const isTag = !BASE_LISTS.some((id) => id === list);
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
      { data: found.done, title: "Done", tone: "done" },
    ]);
    empty = <NoResults message={`No tasks match “${search}”`} />;
  } else if (isTag) {
    items = tagListItems(tagged);
    empty = <EmptyMessage>No tasks with this tag yet.</EmptyMessage>;
  } else if (list === "today") {
    // In the web Today view's order.
    items = buildSectionItems([
      { data: overdueTasks, day: today, title: "Overdue", tone: "overdue" },
      { data: unplannedTasks, day: today, title: "Unplanned" },
      { data: plannedTasks, title: "Planned" },
      { data: doneTasks, title: "Done", tone: "done" },
    ]);
    empty = <EmptyMessage>Nothing planned for today.</EmptyMessage>;
  } else if (list === "upcoming") {
    items = buildSectionItems(
      upcomingDays(tasks, today).map(({ date, tasks: dayTasks }) => ({
        data: dayTasks,
        day: date,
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
  isBuiltAhead?: boolean;
  /** A finger is on its chip. */
  isPressed?: boolean;
  isShown: boolean;
  /** What the list on screen draws past `KEPT_ROWS`. */
  moreRows: number;
  onShowButtons: (row: SwipeableMethods) => void;
  /** Null when not selecting. */
  selected: ReadonlySet<string> | null;
}

function TaskList({
  data,
  itemCountRef,
  list,
  ...props
}: TaskListProps & {
  data: ListData;
  itemCountRef: React.RefObject<number>;
  /** "inbox", "today", "upcoming", or a tag's ID. */
  list: string;
}) {
  const content = useListItems(list, "", data);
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
  isBuiltAhead = false,
  isPressed = false,
  isShown,
  moreRows,
  onShowButtons,
  selected,
}: TaskListProps & { content: ReturnType<typeof useListItems> }) {
  // Kept from then on: taken down, its rows fade out over the next list.
  const [isBuilt, setIsBuilt] = React.useState(false);
  if (!isBuilt && (isBuiltAhead || isPressed || isShown)) {
    setIsBuilt(true);
  }

  const laterItems = React.useDeferredValue(items);
  const laterSelected = React.useDeferredValue(selected);
  const laterCompleting = React.useDeferredValue(completing);
  const source = isShown ? items : laterItems;

  return (
    // Taken down with its tag, its rows don't fade out over the Inbox.
    <LayoutAnimationConfig skipExiting>
      <View
        accessibilityElementsHidden={!isShown}
        // Without it React Native drops the view while it has no style, and
        // showing or hiding the list moves every row to another parent.
        collapsable={false}
        pointerEvents={isShown ? "auto" : "none"}
        style={!isShown && (isPressed ? UNDER_FINGER : OFF_SCREEN)}
      >
        {source.length === 0 && empty}
        {isBuilt && source.length > 0 ? (
          <TabRows
            actions={actions}
            completing={isShown ? completing : laterCompleting}
            hiddenTagId={hiddenTagId}
            isShown={isShown}
            items={source}
            limit={KEPT_ROWS + (isShown ? moreRows : 0)}
            onShowButtons={onShowButtons}
            search={search}
            selected={isShown ? selected : laterSelected}
            today={today}
          />
        ) : null}
      </View>
    </LayoutAnimationConfig>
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
        <Stack.Toolbar.Menu accessibilityLabel="More" icon={BAR_ICONS.more}>
          {/* The bar for the selected tasks is SwiftUI. */}
          {Platform.OS === "android" ? null : (
            <Stack.Toolbar.MenuAction icon="checklist" onPress={onSelect}>
              Select
            </Stack.Toolbar.MenuAction>
          )}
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
          icon={BAR_ICONS.add}
          onPress={onNewTask}
        />
        <Stack.Toolbar.Button
          accessibilityLabel="Search tasks"
          icon={BAR_ICONS.search}
          onPress={onOpenSearch}
        />
      </Stack.Toolbar>
    </>
  );
}

/** Opens what a widget's link asks for: a list, or a new task's form. */
function useWidgetLink(
  composerRef: React.RefObject<TaskComposerHandle | null>,
  tagsQuery: ReturnType<typeof useTags>["tagsQuery"]
) {
  const router = useRouter();
  const pane = useWorkspacePane();
  const showList = useSetAtom(showListAtom);
  const timeZone = getSystemTimeZone();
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
    // Cleared once read, so the same link works again.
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
      showList("today");
    }
    const linked = newTaskFromLink(
      { compose: link.compose, start: link.start, tag: link.tag },
      Temporal.Now.zonedDateTimeISO(timeZone),
      tagsQuery.data?.map((tag) => tag.id) ?? []
    );
    if (linked) {
      composerRef.current?.open(linked);
    }
  }, [
    composerRef,
    isLinkReady,
    link.compose,
    link.start,
    link.tag,
    link.view,
    pane,
    router,
    showList,
    tagsQuery.data,
    timeZone,
  ]);
}

export default function TasksScreen() {
  const refreshTint = useColor("refreshTint");
  const today = useAtomValue(todayPlainDateAtom);
  const router = useRouter();

  const { sections, tasksQuery } = useTaskSections();
  const { tagsQuery } = useTags();
  const tags = tagsQuery.data ?? [];

  const lists = [...BASE_LISTS, ...tags.map((tag) => tag.id)];
  const [picked, setPicked] = useAtom(pickedListAtom);
  const pressed = useAtomValue(pressedListAtom);
  const { id: list, name: listTitle } = selectedList(picked, tags);
  const showList = useSetAtom(showListAtom);
  const scrollRef = React.useRef<ScrollViewInstance>(null);
  const headerHeight = useHeaderHeight();
  const grewAt = React.useRef(0);
  const itemCountRef = React.useRef(0);
  const committedList = React.useRef(list);
  const pane = useWorkspacePane();
  const inSidebar = useWorkspaceRole() === "sidebar";
  React.useLayoutEffect(() => {
    if (committedList.current !== list) {
      committedList.current = list;
      grewAt.current = 0;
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
  // The hidden lists are built one per timer, which lets the server's answers
  // in between: idle callbacks run back to back in React Native.
  const [drawnLists, setDrawnLists] = React.useState(0);
  const isLoaded = tasksQuery.data !== undefined;
  // In a workspace drawn as the window resizes, not until its buttons have
  // settled: React drew the lists one after another first, and the buttons
  // came 300 to 500 ms later.
  const isWaiting = pane?.buttonsSettled === false;
  // The sidebar holds still while something is carried.
  const isDragging = useAtomValue(sidebarDraggingAtom);
  React.useEffect(() => {
    if (!isLoaded || isWaiting || drawnLists >= lists.length) {
      return;
    }
    const timer = setTimeout(
      () => React.startTransition(() => setDrawnLists(drawnLists + 1)),
      0
    );
    return () => clearTimeout(timer);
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

  useWidgetLink(composer, tagsQuery);

  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const isOffline = useAtomValue(isOfflineAtom);

  function handleRefresh() {
    setIsRefreshing(true);
    void Promise.all([tasksQuery.refetch(), tagsQuery.refetch()]).finally(
      () => {
        setIsRefreshing(false);
      }
    );
  }

  const {
    completeAll,
    completing,
    isNoticeShown,
    markWorked,
    toggleDone,
    undoNotice,
  } = useTaskTicks();
  const { moveTo, onDelete, remove, update } = useTaskListActions();
  const { closeRowButtons, showRowButtons } = useRowButtons();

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

  const actions: TaskRowActions = {
    onDelete,
    onMoveTo: moveTo,
    onSelect: (task) => {
      closeRowButtons();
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
        onScrollBeginDrag={closeRowButtons}
        ref={scrollRef}
        refreshControl={
          <RefreshControl
            onRefresh={handleRefresh}
            refreshing={isRefreshing && !isOffline}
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
            onPick={(next) => {
              closeRowButtons();
              grewAt.current = 0;
              setGrown({ list: next, rows: 0 });
              setPicked(next);
            }}
            tags={tags}
          />
        )}
        {search && active.items.length > 0 ? (
          <TaskListBody
            actions={actions}
            completing={completing}
            content={active}
            isShown
            moreRows={moreRows}
            onShowButtons={showRowButtons}
            selected={selected}
          />
        ) : null}
        {lists.map((each, index) => (
          <TaskList
            actions={actions}
            completing={completing}
            data={data}
            isBuiltAhead={index < drawnLists}
            isPressed={each === pressed}
            isShown={!search && each === list}
            itemCountRef={itemCountRef}
            key={each}
            list={each}
            moreRows={moreRows}
            onShowButtons={showRowButtons}
            selected={selected}
          />
        ))}
      </ScrollView>

      {/* The last matches can still be scrolled under the bar as they leave. */}
      {Boolean(search) && active.items.length === 0 ? (
        <View className="absolute inset-0" pointerEvents="box-none">
          {active.empty}
        </View>
      ) : null}

      <TaskComposer list={list} onShowList={showList} ref={composer} />

      {undoNotice}

      <TasksHeader
        isAllSelected={isAllSelected}
        isSearchOpen={isSearchOpen}
        listTitle={listTitle}
        onDoneSelecting={() => setSelected(null)}
        onNewTask={() => composer.current?.open()}
        onOpenSearch={() => setSearchText("")}
        onSelect={() => {
          closeRowButtons();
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
