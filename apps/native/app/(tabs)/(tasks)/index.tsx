import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { useTagTaskSections } from "@kompose/state/hooks/use-tag-task-sections";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTaskSections } from "@kompose/state/hooks/use-task-sections";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { getSystemTimeZone } from "@kompose/state/temporal-utils";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { Search } from "lucide-react-native";
import React from "react";
import type { HostInstance } from "react-native";
import {
  AccessibilityInfo,
  RefreshControl,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, { LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SearchBarCommands } from "react-native-screens";
import { Temporal } from "temporal-polyfill";
import { FormChip } from "@/components/form/form";
import { TabTitle } from "@/components/tab-title";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { tagIconMap } from "@/components/tags/tag-icon-map";
import {
  COMPLETED_NOTICE_HEIGHT,
  CompletedNotice,
  useKeyboardHeight,
} from "@/components/tasks/completed-notice";
import { newTaskParamsFromLink } from "@/components/tasks/new-task-link";
import type { TaskRowActions } from "@/components/tasks/task-row";
import { TaskRow } from "@/components/tasks/task-row";
import { searchTasks } from "@/components/tasks/task-search";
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

/**
 * The chips that pick the list: Inbox, Today, Upcoming, and one per tag. A
 * tapped chip turns dark in the next frame; the rows, which take longer to
 * build, follow in a transition.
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
  const [chosen, setChosen] = React.useOptimistic(list);
  function pick(next: string) {
    React.startTransition(() => {
      setChosen(next);
      onPick(next);
    });
  }
  return (
    <ScrollView
      // iOS has no tablist trait; "tabbar" makes VoiceOver say "tab, 1 of 3".
      accessibilityRole="tabbar"
      contentContainerClassName="gap-2 px-4 pt-1 pb-2"
      horizontal
      showsHorizontalScrollIndicator={false}
    >
      <FormChip
        // A tag deleted while its list is open leaves the inbox on screen.
        active={
          chosen !== "today" &&
          chosen !== "upcoming" &&
          !tags.some((tag) => tag.id === chosen)
        }
        onPress={() => pick("inbox")}
      >
        Inbox
      </FormChip>
      <FormChip active={chosen === "today"} onPress={() => pick("today")}>
        Today
      </FormChip>
      <FormChip active={chosen === "upcoming"} onPress={() => pick("upcoming")}>
        Upcoming
      </FormChip>
      {tags.map((tag) => {
        const active = tag.id === chosen;
        return (
          <FormChip
            accessibilityLabel={tag.name}
            active={active}
            key={tag.id}
            onPress={() => pick(tag.id)}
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
 * What a search that finds nothing shows, in the middle of the room between
 * the header and the keyboard (or the tab bar), as iOS's own "No Results"
 * is. The list puts it right under the header, so its top on screen is
 * where that room starts.
 */
function NoResults({ message }: { message: string }) {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [top, setTop] = React.useState<number | null>(null);
  const view = React.useRef<HostInstance>(null);
  return (
    <Animated.View
      className="items-center justify-center px-8"
      onLayout={() => view.current?.measureInWindow((_x, y) => setTop(y))}
      ref={view}
      style={{
        height:
          top === null
            ? undefined
            : windowHeight - top - Math.max(insets.bottom, keyboardHeight),
        transitionDuration: 250,
        transitionProperty: "height",
      }}
    >
      <Icon as={Search} className="text-muted-foreground" size={44} />
      <Text className="font-sans-medium pt-3 text-[20px]">No results</Text>
      <Text className="text-muted-foreground pt-1 text-center text-[15px]">
        {message}
      </Text>
    </Animated.View>
  );
}

export default function TasksScreen() {
  const { isDarkColorScheme } = useColorScheme();
  const timeZone = getSystemTimeZone();
  const today = Temporal.Now.plainDateISO(timeZone);
  const router = useRouter();

  const {
    tasksQuery,
    updateTask,
    inboxTasks,
    overdueTasks,
    plannedTasks,
    unplannedTasks,
    doneTasks,
  } = useTaskSections();
  const { deleteTask } = useTasks();

  const { tagsQuery } = useTags();
  const tags = tagsQuery.data ?? [];

  /** The list on screen: "inbox", "today", "upcoming", or a tag's ID. */
  const [list, setList] = React.useState("inbox");
  // A tag deleted while its list is open leaves the inbox on screen.
  const selectedTag = tags.find((tag) => tag.id === list) ?? null;
  const isToday = list === "today";

  const {
    overdueTasks: tagOverdueTasks,
    todoTasks: tagTodoTasks,
    doneTasks: tagDoneTasks,
  } = useTagTaskSections(selectedTag?.id ?? null);

  /** What is typed in the header's search field; blank shows `list`. */
  const [searchText, setSearchText] = React.useState("");
  const search = searchText.trim();
  const searchBar = React.useRef<SearchBarCommands>(null);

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
    // Before a sheet opens: this clears the params of the route on top.
    router.setParams({
      compose: undefined,
      start: undefined,
      tag: undefined,
      view: undefined,
    });
    if (link.view === "today") {
      // Today is what the link asked to see, not what a search had found.
      searchBar.current?.cancelSearch();
      setList("today");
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

  // The row swiped left to show its buttons. Swiping another row, or
  // scrolling, closes it, as in Mail.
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
    updateTask
      .mutateAsync({ id: task.id, scope: "this", task: { status: "done" } })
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
    updateTask.mutate({
      id,
      scope: "this",
      task: { status: "todo", updatedAt },
    });
  }

  const actions: TaskRowActions = {
    onDelete: (task) =>
      askDeleteTask(task, (scope) => deleteTask.mutate({ id: task.id, scope })),
    onMoveTo: (task, startDate) =>
      updateTask.mutate({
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

  let items: TaskListItem[];
  let empty: React.ReactElement;
  if (search) {
    const found = searchTasks(tasksQuery.data ?? [], search);
    items = buildSectionItems([
      { data: found.todo, title: "To do" },
      { data: found.done, title: "Done" },
    ]);
    empty = <NoResults message={`No tasks match “${search}”`} />;
  } else if (selectedTag) {
    items = buildSectionItems(
      buildTagSections(tagOverdueTasks, tagTodoTasks, tagDoneTasks)
    );
    empty = <EmptyMessage>No tasks with this tag yet.</EmptyMessage>;
  } else if (isToday) {
    items = buildSectionItems(
      buildTodaySections(overdueTasks, plannedTasks, unplannedTasks, doneTasks)
    );
    empty = <EmptyMessage>Nothing planned for today.</EmptyMessage>;
  } else if (list === "upcoming") {
    items = buildSectionItems(upcomingSections(tasksQuery.data ?? [], today));
    empty = <EmptyMessage>Nothing planned after today.</EmptyMessage>;
  } else {
    items = inboxTasks.map((task) => ({ task, type: "task" }));
    empty = (
      <EmptyMessage>Your inbox is empty. Tap + to add a task.</EmptyMessage>
    );
  }

  return (
    <>
      <TabTitle>Tasks</TabTitle>

      {/* First, so the tab bar shrinks as this list scrolls. */}
      <Animated.FlatList
        // Room to scroll the last row out from under the Undo notice.
        contentContainerStyle={{
          paddingBottom: 24 + (completed ? COMPLETED_NOTICE_HEIGHT : 0),
        }}
        contentInsetAdjustmentBehavior="automatic"
        data={items}
        itemLayoutAnimation={LinearTransition.duration(180)}
        // While searching, a drag over the results puts the keyboard away
        // and a tap on a row acts at once.
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item) =>
          item.type === "header" ? `header-${item.title}` : item.task.id
        }
        ListEmptyComponent={
          tasksQuery.isLoading ? (
            <EmptyMessage>Loading tasks…</EmptyMessage>
          ) : (
            empty
          )
        }
        ListHeaderComponent={
          search ? undefined : (
            <ListChips list={list} onPick={setList} tags={tags} />
          )
        }
        onScrollBeginDrag={() => rowShowingButtons.current?.close()}
        refreshControl={
          <RefreshControl
            onRefresh={handleRefresh}
            refreshing={isRefreshing}
            tintColor={isDarkColorScheme ? "#fafafa" : "#0a0a0a"}
          />
        }
        renderItem={({ item }) =>
          item.type === "header" ? (
            <View
              accessibilityLabel={`${item.title}, ${item.count} ${item.count === 1 ? "task" : "tasks"}`}
              accessibilityRole="header"
              accessible
              className="bg-background flex-row items-baseline gap-1.5 px-4 pt-6 pb-1"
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
            </View>
          ) : (
            <TaskRow
              actions={actions}
              completing={completing.has(item.task.id)}
              hiddenTagId={search ? null : (selectedTag?.id ?? null)}
              onShowButtons={showRowButtons}
              task={item.task}
              timeZone={timeZone}
              today={today}
            />
          )
        }
      />

      <Stack.SearchBar
        onCancelButtonPress={() => setSearchText("")}
        onChangeText={(event) => setSearchText(event.nativeEvent.text)}
        placeholder="Search"
        placement="stacked"
        ref={searchBar}
      />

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
        <Stack.Toolbar.Button
          accessibilityLabel="Search"
          icon="magnifyingglass"
          onPress={() => searchBar.current?.focus()}
        />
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
                ...(selectedTag ? { tagId: selectedTag.id } : {}),
              },
              pathname: "/task/new",
            });
          }}
        />
      </Stack.Toolbar>
    </>
  );
}
