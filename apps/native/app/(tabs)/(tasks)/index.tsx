import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTagTaskSections } from "@kompose/state/hooks/use-tag-task-sections";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTaskSections } from "@kompose/state/hooks/use-task-sections";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { getSystemTimeZone } from "@kompose/state/temporal-utils";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import React from "react";
import type { LayoutChangeEvent, ScrollViewInstance } from "react-native";
import {
  AccessibilityInfo,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, { FadeOut, LinearTransition } from "react-native-reanimated";
import { Temporal } from "temporal-polyfill";
import { FormChip } from "@/components/form/form";
import { TabTitle } from "@/components/tab-title";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { tagIconMap } from "@/components/tags/tag-icon-map";
import {
  COMPLETED_NOTICE_HEIGHT,
  CompletedNotice,
} from "@/components/tasks/completed-notice";
import { newTaskParamsFromLink } from "@/components/tasks/new-task-link";
import type { TaskRowActions } from "@/components/tasks/task-row";
import { TaskRow } from "@/components/tasks/task-row";
import { upcomingSections } from "@/components/tasks/upcoming-tasks";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColorScheme } from "@/lib/color-scheme-context";
import { askDeleteTask } from "@/lib/scope-alert";
import { cn } from "@/lib/utils";

interface TaskSection {
  data: TaskSelectDecoded[];
  title: string;
  tone?: "overdue";
}

/** How many days from today a task added from a list starts, if it has a day. */
const NEW_TASK_STARTS_IN_DAYS: Record<string, number | undefined> = {
  today: 0,
  upcoming: 1,
};

/** How long a row stays, checked, after it is marked done. */
const COMPLETE_BEAT_MS = 300;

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

type TaskListItem =
  | { count: number; title: string; tone?: "overdue"; type: "header" }
  | { type: "task"; task: TaskSelectDecoded };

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
    sections.push({ data: unplannedTasks, title: "Unplanned" });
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
      items.push({ task, type: "task" });
    }
  }
  return items;
}

/** The room left between the active chip and the screen's edge. */
const CHIP_EDGE = 16;

/**
 * The chips that pick the list: Inbox, Today, Upcoming, and one per tag.
 * The active chip is kept in view whenever the list changes (a tap, a link,
 * a tag added or deleted), so the list on screen always has its chip lit.
 */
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
  const scroll = React.useRef<ScrollViewInstance>(null);
  const chips = React.useRef(new Map<string, { width: number; x: number }>());
  const shown = React.useRef({ width: 0, x: 0 });

  /** Scrolls the row as little as shows all of `id`'s chip. */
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
      <FormChip
        active={list === id}
        onLayout={chipLayout(id)}
        onPress={() => onPick(id)}
      >
        {label}
      </FormChip>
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
          <FormChip
            accessibilityLabel={tag.name}
            active={active}
            key={tag.id}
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
  limit,
  onShowButtons,
  today,
}: {
  actions: TaskRowActions;
  completing: ReadonlySet<string>;
  /** In a tag's own list, rows don't repeat that tag. */
  hiddenTagId: string | null;
  isShown: boolean;
  items: TaskListItem[];
  /** How many of `items` to draw. */
  limit: number;
  onShowButtons: (row: SwipeableMethods) => void;
  today: Temporal.PlainDate;
}) {
  const timeZone = getSystemTimeZone();
  // Only the list on screen animates, and its rows are given these again
  // each time it is shown. iOS takes a hidden list's native views down, and
  // Reanimated drops a view's animations with it; a hidden row that kept
  // its exit would also fade out over the list that replaces it.
  const moves = isShown ? ROW_MOVES : undefined;
  const leaves = isShown ? ROW_LEAVES : undefined;
  return (
    <>
      {items.slice(0, limit).map((item) =>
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
          <Animated.View exiting={leaves} key={item.task.id} layout={moves}>
            <TaskRow
              actions={actions}
              completing={completing.has(item.task.id)}
              hiddenTagId={hiddenTagId}
              onShowButtons={onShowButtons}
              task={item.task}
              timeZone={timeZone}
              today={today}
            />
          </Animated.View>
        )
      )}
    </>
  );
}

/**
 * The rows of one list. Every list keeps its first screenful built, so that
 * a chip swaps the rows in the frame it is tapped: building a screen of rows
 * takes 100 to 200 ms, laying one out a frame. A list that isn't on screen
 * is not displayed, and is brought up to date when React has nothing more
 * urgent to do.
 *
 * Not displayed, and not see-through: a sheet opened over the screen starts
 * its slide about 45 ms later when the hidden rows are laid out under it.
 */
function TaskList({
  actions,
  completing,
  isShown,
  list,
  onShowButtons,
  rows,
}: {
  actions: TaskRowActions;
  completing: ReadonlySet<string>;
  isShown: boolean;
  /** "inbox", "today", "upcoming", or a tag's ID. */
  list: string;
  onShowButtons: (row: SwipeableMethods) => void;
  /** How many rows to draw. The list on screen draws `FIRST_ROWS` at least. */
  rows: number;
}) {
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
    empty = <EmptyMessage>Nothing planned or due after today.</EmptyMessage>;
  } else {
    items = inboxTasks.map((task) => ({ task, type: "task" }));
    empty = (
      <EmptyMessage>Your inbox is empty. Tap + to add a task.</EmptyMessage>
    );
  }
  if (tasksQuery.isLoading) {
    empty = <EmptyMessage>Loading tasks…</EmptyMessage>;
  }

  // Deferred: what a hidden list draws changes when React has nothing more
  // urgent to do. The list on screen never waits for a change to its tasks.
  const laterItems = React.useDeferredValue(items);
  const laterRows = React.useDeferredValue(rows);
  const laterCompleting = React.useDeferredValue(completing);
  const source = isShown ? items : laterItems;

  return (
    <View
      accessibilityElementsHidden={!isShown}
      className={isShown ? undefined : "hidden"}
      // Always a view of its own. React Native would leave it out while it
      // has no style, and showing or hiding the list would then move every
      // row to another parent, which takes a few frames.
      collapsable={false}
      pointerEvents={isShown ? "auto" : "none"}
    >
      {source.length === 0 ? (
        empty
      ) : (
        <TaskRows
          actions={actions}
          completing={isShown ? completing : laterCompleting}
          hiddenTagId={isTag ? list : null}
          isShown={isShown}
          items={source}
          limit={isShown ? Math.max(laterRows, FIRST_ROWS) : laterRows}
          onShowButtons={onShowButtons}
          today={today}
        />
      )}
    </View>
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

  const lists = ["inbox", "today", "upcoming", ...tags.map((tag) => tag.id)];
  const [picked, setPicked] = React.useState("inbox");
  // A tag deleted while its list is open leaves the inbox on screen.
  const list = lists.includes(picked) ? picked : "inbox";
  /** How many rows past `KEPT_ROWS` the list on screen draws. */
  const [moreRows, setMoreRows] = React.useState(0);
  /** The height of the rows when the list on screen last drew more. */
  const grewAt = React.useRef(0);
  // The other lists are first drawn one at a time, each when the app is
  // idle: drawing them all at once would hold up a touch for as long as
  // the app takes to build every row.
  const [drawnLists, setDrawnLists] = React.useState(0);
  const isLoaded = tasksQuery.data !== undefined;
  React.useEffect(() => {
    if (!isLoaded || drawnLists >= lists.length) {
      return;
    }
    const idle = requestIdleCallback(() =>
      React.startTransition(() => setDrawnLists(drawnLists + 1))
    );
    return () => cancelIdleCallback(idle);
  }, [drawnLists, isLoaded, lists.length]);

  // Links from the Home Screen widgets (documents/mobile.md). The params are
  // cleared once read, so the same link works a second time.
  const link = useLocalSearchParams<{
    compose?: string;
    start?: string;
    tag?: string;
    view?: string;
  }>();
  // A linked tag is checked against the user's tags, so it waits for them.
  const isLinkReady =
    Boolean(link.compose || link.view) && !(link.tag && tagsQuery.isPending);
  // Not a layout effect: the header re-renders with the link, and the search
  // bar's ref is empty until its own layout effect has run.
  React.useEffect(() => {
    if (!isLinkReady) {
      return;
    }
    // Before a page opens: this clears the params of the route on top.
    router.setParams({
      compose: undefined,
      start: undefined,
      tag: undefined,
      view: undefined,
    });
    if (link.view === "today") {
      setPicked("today");
    }
    const params = newTaskParamsFromLink(
      { compose: link.compose, start: link.start, tag: link.tag },
      Temporal.Now.zonedDateTimeISO(timeZone),
      tagsQuery.data?.map((tag) => tag.id) ?? []
    );
    if (params) {
      router.push({ params: { ...params }, pathname: "/task/new" });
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
  /** The task the Undo notice is about, as it was before it was completed. */
  const [completed, setCompleted] = React.useState<Pick<
    TaskSelectDecoded,
    "id" | "title" | "updatedAt"
  > | null>(null);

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

  function complete(task: TaskSelectDecoded) {
    beats.current.delete(task.id);
    const notice = {
      id: task.id,
      title: task.title,
      updatedAt: task.updatedAt,
    };
    const hideNotice = () =>
      setCompleted((current) => (current === notice ? null : current));
    updateAndWait({ id: task.id, scope: "this", task: { status: "done" } })
      // `notifyError` has shown the failure, and the task is to-do again.
      .catch(hideNotice)
      .finally(() => setIsCompleting(task.id, false));

    setCompleted(notice);
    AccessibilityInfo.announceForAccessibility(
      `Completed ${task.title}. Undo is above the tab bar.`
    );
    // VoiceOver needs longer than 4 seconds to read this and reach Undo.
    AccessibilityInfo.isScreenReaderEnabled().then((isScreenReaderOn) =>
      setTimeout(hideNotice, isScreenReaderOn ? 20_000 : 4000)
    );
  }

  /**
   * Undo passes the `updatedAt` the task had before it was completed, so the
   * Inbox, which lists the newest update first, shows it where it was.
   */
  function markTodo(id: string, updatedAt?: Temporal.Instant) {
    setIsCompleting(id, false);
    update({ id, scope: "this", task: { status: "todo", updatedAt } });
  }

  const actions: TaskRowActions = {
    onDelete: (task) =>
      askDeleteTask(task, (scope) => remove({ id: task.id, scope })),
    onMoveTo: (task, startDate) =>
      update({
        id: task.id,
        scope: "this",
        task: startDate ? { startDate } : { startDate: null, startTime: null },
      }),
    onToggleDone: (task) => {
      const beat = beats.current.get(task.id);
      if (beat) {
        // Tapped again within the beat: it was never written.
        clearTimeout(beat);
        beats.current.delete(task.id);
        setIsCompleting(task.id, false);
      } else if (task.status === "done") {
        markTodo(task.id);
      } else {
        setIsCompleting(task.id, true);
        beats.current.set(
          task.id,
          setTimeout(() => complete(task), COMPLETE_BEAT_MS)
        );
      }
    },
  };

  return (
    <>
      <TabTitle>Tasks</TabTitle>

      {/* First, so the tab bar shrinks as this scrolls. One scroll view for
          every list: the chips stay where they are when the rows under them
          change. */}
      <ScrollView
        // Room to scroll the last row out from under the Undo notice.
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
        refreshControl={
          <RefreshControl
            onRefresh={handleRefresh}
            refreshing={isRefreshing}
            tintColor={isDarkColorScheme ? "#fafafa" : "#0a0a0a"}
          />
        }
        scrollEventThrottle={100}
      >
        <ListChips
          list={list}
          onPick={(next) => {
            rowShowingButtons.current?.close();
            grewAt.current = 0;
            setMoreRows(0);
            setPicked(next);
          }}
          tags={tags}
        />
        {lists.map((each, index) => {
          const isShown = each === list;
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
              onShowButtons={showRowButtons}
              rows={rows}
            />
          );
        })}
      </ScrollView>

      {completed ? (
        <CompletedNotice
          onUndo={() => {
            setCompleted(null);
            markTodo(completed.id, completed.updatedAt);
          }}
          title={completed.title}
        />
      ) : null}

      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu accessibilityLabel="Tags" icon="tag">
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
        <Stack.Toolbar.Button
          accessibilityLabel="New task"
          icon="plus"
          onPress={() => {
            // A new task belongs to the list it was added from.
            const startsIn = NEW_TASK_STARTS_IN_DAYS[list];
            router.push({
              params: {
                ...(startsIn === undefined
                  ? {}
                  : { startDate: today.add({ days: startsIn }).toString() }),
                ...(tags.some((tag) => tag.id === list) ? { tagId: list } : {}),
              },
              pathname: "/task/new",
            });
          }}
        />
      </Stack.Toolbar>
    </>
  );
}
