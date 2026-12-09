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
import {
  AccessibilityInfo,
  Alert,
  RefreshControl,
  ScrollView,
} from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
  FadeOut,
  LinearTransition,
  useAnimatedRef,
  useScrollOffset,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SearchBarCommands } from "react-native-screens";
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
import {
  newTaskForList,
  newTaskFromLink,
} from "@/components/tasks/new-task-link";
import { pickedListAtom } from "@/components/tasks/picked-list";
import { SelectionBar } from "@/components/tasks/selection-bar";
import type { SearchControls } from "@/components/tasks/sidebar-search";
import {
  SidebarSearch,
  useSearchText,
} from "@/components/tasks/sidebar-search";
import type { TaskComposerHandle } from "@/components/tasks/task-composer";
import { TaskComposer } from "@/components/tasks/task-composer";
import type { TaskRowActions } from "@/components/tasks/task-row";
import { TaskRow } from "@/components/tasks/task-row";
import { searchTasks } from "@/components/tasks/task-search";
import { selectedTaskIdsAtom } from "@/components/tasks/task-selection";
import { upcomingSections } from "@/components/tasks/upcoming-tasks";
import { Icon } from "@/components/ui/icon";
import { NoResults } from "@/components/ui/no-results";
import { Text } from "@/components/ui/text";
import { listName } from "@/components/workspace/list-rail";
import { useShortcuts } from "@/components/workspace/shortcuts";
import {
  DragToCalendar,
  useDraggedTask,
} from "@/components/workspace/task-drag";
import { useWorkspacePane } from "@/components/workspace/workspace";
import { useColorScheme } from "@/lib/color-scheme-context";
import { useIsInSidebar, useIsWorkspace, useSurface } from "@/lib/layout";
import { askDeleteTask } from "@/lib/scope-alert";
import { cn } from "@/lib/utils";

interface TaskSection {
  data: TaskSelectDecoded[];
  /** Its tasks are in the order they were put in by hand, and can be dragged. */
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

/**
 * How many rows the list on screen draws, and how many more each time its
 * end is within a screen of the bottom.
 */
const KEPT_ROWS = 30;
/**
 * How many rows of each list stay built while another list is on screen: a
 * screenful, which is what a chip shows in the frame it is tapped. The rest
 * of `KEPT_ROWS` follow in the next.
 */
const FIRST_ROWS = 12;

/** How long rows take to close up over a row that leaves, or make room for one. */
const ROW_MOVE_MS = 180;
const ROW_MOVES = LinearTransition.duration(ROW_MOVE_MS);
// The rows under a leaving row slide up over it while it fades, so it reads
// as collapsing. A row that joins is uncovered by the rows sliding off it.
const ROW_LEAVES = FadeOut.duration(ROW_MOVE_MS);

/**
 * How long a finger rests on a row before moving it picks the row up. iOS
 * opens the row's menu at about 500 ms, so this leaves time to start the
 * drag, and a scroll or a swipe has moved long before it.
 */
const ROW_HOLD_MS = 250;
const HELD_ROW = { opacity: 0 };

/** The header's worded buttons are in the title's face, as "Today" is. */
const BAR_BUTTON_FONT = { fontFamily: "Sentient-Medium" };

type TaskListItem =
  | { count: number; title: string; tone?: "overdue"; type: "header" }
  | { movable: boolean; type: "task"; task: TaskSelectDecoded };

const taskIdOf = (item: TaskListItem) =>
  item.type === "task" ? item.task.id : null;

// Build the Today view sections to match the web Today view ordering.
function buildTodaySections(
  overdueTasks: TaskSelectDecoded[],
  plannedTasks: TaskSelectDecoded[],
  unplannedTasks: TaskSelectDecoded[],
  doneTasks: TaskSelectDecoded[]
): TaskSection[] {
  const sections: TaskSection[] = [];
  if (overdueTasks.length > 0) {
    sections.push({ data: overdueTasks, title: "Overdue", tone: "overdue" });
  }
  if (unplannedTasks.length > 0) {
    sections.push({ data: unplannedTasks, movable: true, title: "Unplanned" });
  }
  if (plannedTasks.length > 0) {
    sections.push({ data: plannedTasks, title: "Planned" });
  }
  if (doneTasks.length > 0) {
    sections.push({ data: doneTasks, title: "Done" });
  }
  return sections;
}

function buildTagSections(
  overdueTasks: TaskSelectDecoded[],
  todoTasks: TaskSelectDecoded[],
  doneTasks: TaskSelectDecoded[]
): TaskSection[] {
  const sections: TaskSection[] = [];
  if (overdueTasks.length > 0) {
    sections.push({ data: overdueTasks, title: "Overdue", tone: "overdue" });
  }
  if (todoTasks.length > 0) {
    sections.push({ data: todoTasks, title: "To do" });
  }
  if (doneTasks.length > 0) {
    sections.push({ data: doneTasks, title: "Done" });
  }
  return sections;
}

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

/** The chips that pick the list: Inbox, Today, Upcoming, and one per tag. */
function ListChips({
  list,
  onPick,
  tags,
}: {
  /** The list on screen: "inbox", "today", "upcoming", or a tag's ID. */
  list: string;
  onPick: (list: string) => void;
  tags: TagSelect[];
}) {
  // The workspace's sidebar has the rail of lists beside it instead.
  if (useIsInSidebar()) {
    return null;
  }
  return (
    <ScrollView
      // iOS has no tablist trait; "tabbar" makes VoiceOver say "tab, 1 of 3".
      accessibilityRole="tabbar"
      contentContainerClassName="gap-2 px-4 pt-1 pb-2"
      horizontal
      showsHorizontalScrollIndicator={false}
    >
      <FormChip active={list === "inbox"} onPress={() => onPick("inbox")}>
        Inbox
      </FormChip>
      <FormChip active={list === "today"} onPress={() => onPick("today")}>
        Today
      </FormChip>
      <FormChip active={list === "upcoming"} onPress={() => onPick("upcoming")}>
        Upcoming
      </FormChip>
      {tags.map((tag) => {
        const active = tag.id === list;
        return (
          <FormChip
            accessibilityLabel={tag.name}
            active={active}
            key={tag.id}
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
              <TagGlyph className="text-muted-foreground" size={15} tag={tag} />
            )}
            <Text className={cn("text-[15px]", active && "text-background")}>
              {tag.name}
            </Text>
          </FormChip>
        );
      })}
    </ScrollView>
  );
}

/** What a list with no rows says, under the chips. */
function EmptyMessage({ children }: { children: string }) {
  return (
    <Text className="text-muted-foreground px-8 pt-16 text-center">
      {children}
    </Text>
  );
}

/**
 * A list's rows. Showing or hiding the list changes only `isShown` here,
 * and `TaskRow` is memoized, so no row is drawn again then: that costs a
 * few frames in a long list, even with every row the same.
 */
function TaskRows({
  actions,
  completing,
  hiddenTagId,
  isShown,
  items,
  onMoveBy,
  onShowButtons,
  reorder,
  search,
  selected,
  today,
}: {
  actions: TaskRowActions;
  completing: ReadonlySet<string>;
  /** In a tag's own list, rows don't repeat that tag. */
  hiddenTagId: string | null;
  isShown: boolean;
  /** The rows to draw. */
  items: TaskListItem[];
  /** VoiceOver's way to reorder: a movable task one place up or down. */
  onMoveBy: (id: string, by: -1 | 1) => void;
  onShowButtons: (row: SwipeableMethods) => void;
  /** The drag that puts the list's movable rows in another order. */
  reorder: Pick<
    ReturnType<typeof useRowDrag>,
    "copy" | "heldId" | "onRowLayout" | "order"
  >;
  /** What is being searched for, or "": rows tint where they have it. */
  search: string;
  selected: ReadonlySet<string> | null;
  today: Temporal.PlainDate;
}) {
  const timeZone = getSystemTimeZone();
  // Only the list on screen animates, and its rows are given these again
  // each time it is shown. iOS takes a hidden list's native views down, and
  // Reanimated drops a view's animations with it; a hidden row that kept
  // its exit would also fade out over the list that replaces it.
  const moves = isShown ? ROW_MOVES : undefined;
  const leaves = isShown ? ROW_LEAVES : undefined;
  const { heldId, onRowLayout, order } = reorder;
  const drawn = order ? inDragOrder(items, order, taskIdOf) : items;
  const held = heldId
    ? items.find((item) => taskIdOf(item) === heldId)
    : undefined;
  const movableIds = items.flatMap((item) =>
    item.type === "task" && item.movable ? [item.task.id] : []
  );
  const row = (task: TaskSelectDecoded) => {
    const place = movableIds.indexOf(task.id);
    return (
      <TaskRow
        actions={actions}
        canMoveDown={place !== -1 && place < movableIds.length - 1}
        canMoveUp={place > 0}
        completing={completing.has(task.id)}
        hiddenTagId={hiddenTagId}
        onMoveBy={onMoveBy}
        onShowButtons={onShowButtons}
        search={search}
        selected={selected ? selected.has(task.id) : null}
        task={task}
        timeZone={timeZone}
        today={today}
      />
    );
  };
  const surface = useSurface().className;
  return (
    <>
      {drawn.map((item) =>
        item.type === "header" ? (
          <Animated.View
            accessibilityLabel={`${item.title}, ${item.count} ${item.count === 1 ? "task" : "tasks"}`}
            accessibilityRole="header"
            accessible
            className={`${surface} flex-row items-baseline gap-1.5 px-4 pt-6 pb-1`}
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
            <DragToCalendar
              actions={actions}
              enabled={!(selected || completing.has(item.task.id))}
              task={item.task}
            >
              {row(item.task)}
            </DragToCalendar>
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

/**
 * What a list holds: its headings and tasks in order, and what it says when
 * it has none. With `search`, they are what the search finds, not `list`.
 */
function useListItems(list: string, search: string) {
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
  if (search) {
    const found = searchTasks(tasksQuery.data ?? [], search);
    items = buildSectionItems([
      { data: found.todo, title: "To do" },
      { data: found.done, title: "Done" },
    ]);
    empty = <NoResults message={`No tasks match “${search}”`} />;
  } else if (isTag) {
    items = buildSectionItems(
      buildTagSections(tagged.overdueTasks, tagged.todoTasks, tagged.doneTasks)
    );
    empty = <EmptyMessage>No tasks with this tag yet.</EmptyMessage>;
  } else if (list === "today") {
    items = buildSectionItems(
      buildTodaySections(overdueTasks, plannedTasks, unplannedTasks, doneTasks)
    );
    empty = <EmptyMessage>Nothing planned for today.</EmptyMessage>;
  } else if (list === "upcoming") {
    items = buildSectionItems(upcomingSections(tasksQuery.data ?? [], today));
    empty = <EmptyMessage>Nothing planned after today.</EmptyMessage>;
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

/**
 * The rows of one list. Every list keeps its first screenful built, so that
 * a chip swaps the rows in the frame it is tapped: building a screen of rows
 * takes 100 to 200 ms, laying one out a frame. A list that isn't on screen
 * is not displayed, and is brought up to date when React has nothing more
 * urgent to do.
 *
 * Not displayed, and not see-through: a page opened over the screen starts
 * its slide about 45 ms later when the hidden rows are laid out under it.
 */
function TaskList({
  actions,
  completing,
  isShown,
  list,
  onReorder,
  onShowButtons,
  rows,
  scroll,
  search = "",
  selected,
}: {
  actions: TaskRowActions;
  completing: ReadonlySet<string>;
  isShown: boolean;
  /** "inbox", "today", "upcoming", or a tag's ID. */
  list: string;
  /** Saves the place a task was dragged to. */
  onReorder: (id: string, sortKey: string) => void;
  onShowButtons: (row: SwipeableMethods) => void;
  /** How many rows to draw. The list on screen draws `FIRST_ROWS` at least. */
  rows: number;
  scroll: RowScroll;
  /** The search field's text: the rows are then what it finds, not `list`. */
  search?: string;
  /** The tasks picked while selecting, by ID. Null when not selecting. */
  selected: ReadonlySet<string> | null;
}) {
  const { empty, isTag, items, today } = useListItems(list, search);

  // Deferred: what a hidden list draws changes when React has nothing more
  // urgent to do. The list on screen never waits for a change to its tasks.
  const laterItems = React.useDeferredValue(items);
  const laterRows = React.useDeferredValue(rows);
  const laterSelected = React.useDeferredValue(selected);
  const source = isShown ? items : laterItems;
  const drawn = source.slice(
    0,
    isShown ? Math.max(laterRows, FIRST_ROWS) : laterRows
  );

  // Rows are dragged in the list on screen, and not while they are being
  // selected, where a touch on a row picks it. In the workspace a held row
  // is dragged onto the calendar instead (`DragToCalendar`).
  const isWorkspace = useIsWorkspace();
  const canReorder = isShown && selected === null && !isWorkspace;
  // Among every movable task, drawn yet or not: the last row drawn may have
  // others after it.
  const move = (id: string, to: (from: number) => number) => {
    const tasks = items.flatMap((item) =>
      item.type === "task" && item.movable ? [item.task] : []
    );
    const from = tasks.findIndex((task) => task.id === id);
    onReorder(id, keyForMove(tasks, { from, now: Date.now(), to: to(from) }));
  };
  const moveBy = (id: string, by: -1 | 1) => move(id, (from) => from + by);
  const { containerRef, copy, gesture, heldId, onRowLayout, order } =
    useRowDrag({
      enabled: canReorder,
      holdMs: ROW_HOLD_MS,
      onMove: ({ id, to }) => move(id, () => to),
      run: canReorder
        ? drawn.flatMap((item) =>
            item.type === "task" && item.movable ? [item.task.id] : []
          )
        : [],
      scroll,
    });

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        accessibilityElementsHidden={!isShown}
        className={isShown ? undefined : "hidden"}
        // Always a view of its own. React Native would leave it out while it
        // has no style, and showing or hiding the list would then move every
        // row to another parent, which takes a few frames.
        collapsable={false}
        pointerEvents={isShown ? "auto" : "none"}
        ref={containerRef}
      >
        {drawn.length === 0 ? (
          empty
        ) : (
          <TaskRows
            actions={actions}
            completing={completing}
            hiddenTagId={isTag && !search ? list : null}
            isShown={isShown}
            items={drawn}
            onMoveBy={moveBy}
            onShowButtons={onShowButtons}
            reorder={{ copy, heldId, onRowLayout, order }}
            search={search}
            selected={isShown ? selected : laterSelected}
            today={today}
          />
        )}
      </Animated.View>
    </GestureDetector>
  );
}

export default function TasksScreen() {
  const { isDarkColorScheme } = useColorScheme();
  const timeZone = getSystemTimeZone();
  const today = useAtomValue(todayPlainDateAtom);
  const router = useRouter();

  const { deleteTask, tasksQuery, updateTask } = useTasks();
  // A mutation is a new object on every render; its functions are not, and
  // the rows of every list are drawn again when what they call changes.
  const { mutate: update, mutateAsync: updateAndWait } = updateTask;
  const { mutate: remove } = deleteTask;

  const { tagsQuery } = useTags();
  const tags = tagsQuery.data ?? [];

  // For a dragged row, which scrolls the list at its edges.
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const rowScroll: RowScroll = {
    // In a tab, the bottom inset is the tab bar's height.
    bars: { bottom: useSafeAreaInsets().bottom, top: useHeaderHeight() },
    offset: useScrollOffset(scrollRef),
    ref: scrollRef,
  };

  const lists = ["inbox", "today", "upcoming", ...tags.map((tag) => tag.id)];
  const [picked, setPicked] = useAtom(pickedListAtom);
  // A tag deleted while its list is open leaves the inbox on screen.
  const list = lists.includes(picked) ? picked : "inbox";
  /** How many rows past `KEPT_ROWS` the list on screen draws. */
  const [grown, setGrown] = React.useState({ list, rows: 0 });
  const moreRows = grown.list === list ? grown.rows : 0;
  /** The height of the rows when the list on screen last drew more. */
  const grewAt = React.useRef(0);
  const draggingTask = useDraggedTask()?.dropped === false;
  // The other lists are first drawn one at a time, each when the app is
  // idle: drawing them all at once would hold up a touch for as long as
  // the app takes to build every row.
  const [drawnLists, setDrawnLists] = React.useState(0);
  const isLoaded = tasksQuery.data !== undefined;
  const pane = useWorkspacePane();
  // In a workspace drawn as the window resizes, not until its buttons have
  // settled: React drew them one after another first, and the buttons came
  // 300 to 500 ms later.
  const isWaiting = pane?.buttonsSettled === false;
  React.useEffect(() => {
    if (!isLoaded || isWaiting || drawnLists >= lists.length) {
      return;
    }
    const idle = requestIdleCallback(() =>
      React.startTransition(() => setDrawnLists(drawnLists + 1))
    );
    return () => cancelIdleCallback(idle);
  }, [drawnLists, isLoaded, isWaiting, lists.length]);

  /** What is typed in the header's search field; blank shows `list`. */
  // The sidebar's search field is always shown, as in an iPad's own
  // sidebars, so its header has two buttons, not three.
  const inSidebar = pane?.role === "sidebar";
  const [searchText, setSearchText] = useSearchText(inSidebar);
  const search = searchText.trim();
  const searchBar = React.useRef<SearchControls>(null);
  const composer = React.useRef<TaskComposerHandle>(null);

  // Links from the Home Screen widgets (documents/mobile.md), and the
  // palette's Show All Tasks (`search`). The params are cleared once read, so
  // the same link works a second time.
  const link = useLocalSearchParams<{
    compose?: string;
    search?: string;
    start?: string;
    tag?: string;
    view?: string;
  }>();
  // A linked tag is checked against the user's tags, so it waits for them.
  const isLinkReady =
    Boolean(link.compose || link.search || link.view) &&
    !(link.tag && tagsQuery.isPending);
  // Not a layout effect: the header re-renders with the link, and the search
  // bar's ref is empty until its own layout effect has run.
  React.useEffect(() => {
    if (!isLinkReady) {
      return;
    }
    router.setParams({
      compose: undefined,
      search: undefined,
      start: undefined,
      tag: undefined,
      view: undefined,
    });
    if (link.search) {
      searchBar.current?.setText(link.search);
      setSearchText(link.search);
    }
    if (link.view === "today") {
      // Today is what the link asked to see, not what a search had found.
      searchBar.current?.cancelSearch();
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
    link.search,
    link.start,
    link.tag,
    link.view,
    router,
    tagsQuery.data,
    timeZone,
    setPicked,
    setSearchText,
  ]);

  // A hardware keyboard's shortcuts, in the workspace (see `useShortcuts`).
  const showList = (next: string) => {
    searchBar.current?.cancelSearch();
    setPicked(next);
  };
  useShortcuts({
    find: () => searchBar.current?.focus(),
    // As the header's +: the composer, in a sidebar shown for it.
    "new-task": () => {
      if (pane && !pane.sidebarShown) {
        pane.toggleSidebar();
      }
      composer.current?.open();
    },
    inbox: () => showList("inbox"),
    "today-list": () => showList("today"),
    upcoming: () => showList("upcoming"),
  });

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

  // A task stays picked while another list or a search is on screen.
  const [selected, setSelected] = useAtom(selectedTaskIdsAtom);
  const selectedTasks = selected
    ? (tasksQuery.data ?? []).filter((task) => selected.has(task.id))
    : [];
  const selectedTodo = selectedTasks.filter((task) => task.status !== "done");
  // Select All is about the list on screen, drawn yet or not.
  const shownIds = useListItems(list, search).items.flatMap((item) =>
    item.type === "task" ? [item.task.id] : []
  );
  const isAllSelected =
    shownIds.length > 0 && shownIds.every((id) => selected?.has(id));

  // The row swiped left to show its buttons. Swiping another row, scrolling
  // or picking another list closes it, as in Mail.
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

  // Outside `actions` because the Schedule menu calls it too. When that
  // menu's callback reached into `actions`, the compiler built `actions`
  // again on every render, and every row was drawn again with it.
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

  /**
   * Puts the tag on every selected task, or takes it off them all when
   * each already has it (`isOnAll`). The bar works that out: a function
   * here that its props called during render had the compiler build
   * `actions` again on every render, as `moveTo` once did.
   */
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

  /** Asks once, with the count, then deletes every selected task. */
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
      <TasksTitle
        list={list}
        searching={search !== ""}
        selectedCount={selected ? selectedTasks.length : null}
        tags={tags}
      />

      {inSidebar ? <SidebarSearch ref={searchBar} /> : null}

      {/* First, so the tab bar shrinks as this scrolls. One scroll view for
          every list: the chips stay where they are when the rows under them
          change. */}
      <Animated.ScrollView
        // Room to scroll the last row out from under the Undo notice.
        contentContainerStyle={{
          paddingBottom: 24 + (completed ? COMPLETED_NOTICE_HEIGHT : 0),
        }}
        contentInsetAdjustmentBehavior="automatic"
        // While searching, a drag over the results puts the keyboard away
        // and a tap on a row acts at once.
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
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
            setGrown({ list, rows: moreRows + KEPT_ROWS });
          }
        }}
        onScrollBeginDrag={() => rowShowingButtons.current?.close()}
        ref={scrollRef}
        refreshControl={
          <RefreshControl
            onRefresh={handleRefresh}
            refreshing={isRefreshing}
            tintColor={isDarkColorScheme ? "#fafafa" : "#0a0a0a"}
          />
        }
        // Holds still while a task is dragged out of it onto the calendar.
        scrollEnabled={!draggingTask}
        scrollEventThrottle={100}
        scrollToOverflowEnabled
      >
        {search ? null : (
          <ListChips
            list={list}
            onPick={(next) => {
              rowShowingButtons.current?.close();
              setPicked(next);
            }}
            tags={tags}
          />
        )}
        {search ? (
          <TaskList
            actions={actions}
            completing={completing}
            isShown
            list={list}
            onReorder={reorder}
            onShowButtons={showRowButtons}
            rows={KEPT_ROWS + moreRows}
            scroll={rowScroll}
            search={search}
            selected={selected}
          />
        ) : null}
        {lists.map((each, index) => {
          const isShown = !search && each === list;
          let rows = 0;
          if (isShown) {
            rows = KEPT_ROWS + moreRows;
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
              onReorder={reorder}
              onShowButtons={showRowButtons}
              rows={rows}
              scroll={rowScroll}
              selected={selected}
            />
          );
        })}
      </Animated.ScrollView>

      {inSidebar ? null : (
        <Stack.SearchBar
          hideWhenScrolling
          onCancelButtonPress={() => setSearchText("")}
          onChangeText={(event) => setSearchText(event.nativeEvent.text)}
          placeholder="Search"
          placement="stacked"
          ref={searchBar as React.RefObject<SearchBarCommands | null>}
        />
      )}

      {/* A new task belongs to the list it was added from. */}
      <TaskComposer
        given={newTaskForList(list, today)}
        list={list}
        onShowList={setPicked}
        ref={composer}
      />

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
          <Stack.Toolbar placement="left">
            <Stack.Toolbar.Button
              onPress={() => setSelected(null)}
              style={BAR_BUTTON_FONT}
              variant="done"
            >
              Done
            </Stack.Toolbar.Button>
          </Stack.Toolbar>
          <Stack.Toolbar placement="right">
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
        <HeaderButtons
          inSidebar={inSidebar}
          onNewTask={() => composer.current?.open()}
          onSearch={() => searchBar.current?.focus()}
          onSelect={() => {
            rowShowingButtons.current?.close();
            setSelected(new Set());
          }}
          tags={tags}
        />
      )}
    </>
  );
}

/** The header's title: in Select, how many are selected. */
function TasksTitle({
  list,
  searching,
  selectedCount,
  tags,
}: {
  list: string;
  /** Whether the rows are what a search found, not `list`'s. */
  searching: boolean;
  /** Null outside Select. */
  selectedCount: number | null;
  tags: TagSelect[];
}) {
  const inSidebar = useIsInSidebar();
  if (selectedCount !== null) {
    return (
      <Stack.Screen
        options={{
          headerTitle:
            selectedCount === 0 ? "Select Tasks" : `${selectedCount} Selected`,
        }}
      />
    );
  }
  // The sidebar's rail names no list, so its title does: the one shown, or
  // the search's.
  let title = "Tasks";
  if (inSidebar) {
    title = searching ? "Search" : listName(list, tags);
  }
  return <TabTitle buttons={inSidebar ? 2 : 3}>{title}</TabTitle>;
}

/** The header's Search, More and New task, outside Select. */
function HeaderButtons({
  inSidebar,
  onNewTask,
  onSearch,
  onSelect,
  tags,
}: {
  inSidebar: boolean;
  onNewTask: () => void;
  onSearch: () => void;
  onSelect: () => void;
  tags: TagSelect[];
}) {
  const router = useRouter();
  if (useWorkspacePane()?.buttonsSettled === false) {
    return null;
  }
  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        accessibilityLabel="Search"
        hidden={inSidebar}
        icon="magnifyingglass"
        onPress={onSearch}
      />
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
    </Stack.Toolbar>
  );
}
