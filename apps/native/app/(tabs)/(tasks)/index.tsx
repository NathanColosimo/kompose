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
import Animated from "react-native-reanimated";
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
import { ROW_LEAVES, ROW_MOVES, TaskRow } from "@/components/tasks/task-row";
import { upcomingSections } from "@/components/tasks/upcoming-tasks";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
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

const KEPT_ROWS = 30;
const FIRST_ROWS = 12;

type TaskListItem =
  | { count: number; title: string; tone?: "overdue"; type: "header" }
  | { type: "task"; task: TaskSelectDecoded };

// Build the Today view sections to match the web Today view ordering.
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
  onPick,
  tags,
}: {
  list: string;
  onPick: (list: string) => void;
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
  today: Temporal.PlainDate;
}) {
  const timeZone = getSystemTimeZone();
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

  const laterItems = React.useDeferredValue(items);
  const laterRows = React.useDeferredValue(rows);
  const laterCompleting = React.useDeferredValue(completing);
  const source = isShown ? items : laterItems;

  return (
    <View
      accessibilityElementsHidden={!isShown}
      className={isShown ? undefined : "hidden"}
      // Without it React Native drops the view while it has no style, and
      // showing or hiding the list moves every row to another parent.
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

  const lists = ["inbox", "today", "upcoming", ...tags.map((tag) => tag.id)];
  const [picked, setPicked] = React.useState("inbox");
  // A tag deleted while its list is open leaves the inbox on screen.
  const list = lists.includes(picked) ? picked : "inbox";
  const [moreRows, setMoreRows] = React.useState(0);
  /** The height of the rows when the list on screen last drew more. */
  const grewAt = React.useRef(0);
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

      {/* First, so the tab bar shrinks as this scrolls. */}
      <ScrollView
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
            tintColor={refreshTint}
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
