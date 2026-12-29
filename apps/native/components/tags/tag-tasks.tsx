import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type { Task } from "@kompose/api/routers/task/contract";
import { changesForDay } from "@kompose/api/routers/task/presentation";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { hasFailedToLoad } from "@kompose/state/failed-queries";
import { useTagTaskSections } from "@kompose/state/hooks/use-tag-task-sections";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { getSystemTimeZone } from "@kompose/state/temporal-utils";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import React from "react";
import { View } from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, { useAnimatedRef } from "react-native-reanimated";
import { LeaveButton } from "@/components/form/form";
import type { TaskRowActions } from "@/components/tasks/task-row";
import { ROW_LEAVES, ROW_MOVES, TaskRow } from "@/components/tasks/task-row";
import { TaskSectionHeading } from "@/components/tasks/task-section-heading";
import { useTaskTicks } from "@/components/tasks/use-task-ticks";
import { LoadFailed } from "@/components/ui/load-failed";
import { ScrolledBar, useTitleRoom } from "@/components/ui/scrolled-bar";
import { Text } from "@/components/ui/text";
import { UNDO_NOTICE_HEIGHT } from "@/components/ui/undo-notice";
import { usePaneSize } from "@/lib/layout";
import { useAskDeleteTask } from "@/lib/scope-alert";
import { TagGlyph } from "./tag-glyph";

/**
 * A screenful of rows: building all of a busy tag's held its page 850 ms
 * before the slide. More are built as the end comes into view, or at once
 * where these don't fill the page.
 */
const FIRST_ROWS = 12;
const MORE_ROWS = 30;

export function TagTasks({ tag }: { tag: TagSelect }) {
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const timeZone = getSystemTimeZone();
  const tasksQuery = useTasksQuery();
  const { deleteTask, updateTaskOrAsk } = useTaskMutations();
  const { mutate: remove } = deleteTask;
  const { doneTasks, overdueTasks, todoTasks } = useTagTaskSections(tag.id);

  const { completing, isNoticeShown, markWorked, toggleDone, undoNotice } =
    useTaskTicks();
  const askDeleteTask = useAskDeleteTask();

  const scroll = useAnimatedRef<Animated.ScrollView>();
  const [drawnRows, setDrawnRows] = React.useState(FIRST_ROWS);
  const { height: paneHeight } = usePaneSize();
  const titleRoom = useTitleRoom();
  const rowShowingButtons = React.useRef<SwipeableMethods | null>(null);
  function showRowButtons(row: SwipeableMethods) {
    if (rowShowingButtons.current !== row) {
      rowShowingButtons.current?.close();
    }
    rowShowingButtons.current = row;
  }

  const actions: TaskRowActions = {
    onDelete: (task) =>
      askDeleteTask(task, (scope) => remove({ id: task.id, scope })),
    onMoveTo: (task, startDate) =>
      updateTaskOrAsk({
        id: task.id,
        scope: "this",
        task: changesForDay(task, startDate, timeZone),
      }),
    onToggleDone: toggleDone,
    onWorked: markWorked,
  };

  const sections: {
    tasks: Task[];
    title: string;
    tone?: "overdue";
  }[] = [
    { tasks: overdueTasks, title: "Overdue", tone: "overdue" },
    { tasks: todoTasks, title: "To do" },
    { tasks: doneTasks, title: "Done" },
  ];

  const hasFailed = hasFailedToLoad(tasksQuery);
  let empty: string | null = null;
  if (tasksQuery.isLoading) {
    empty = "Loading tasks…";
  } else if (sections.every((section) => section.tasks.length === 0)) {
    empty = "No tasks with this tag yet. Tap + to add one.";
  }

  // One flat run of views, keyed by task, so a ticked task's row moves to
  // Done rather than being drawn again there.
  const rows = sections.flatMap(({ tasks, title, tone }) =>
    tasks.length === 0
      ? []
      : [
          <TaskSectionHeading
            count={tasks.length}
            exiting={ROW_LEAVES}
            key={`header-${title}`}
            layout={ROW_MOVES}
            title={title}
            tone={tone}
          />,
          ...tasks.map((task) => (
            <Animated.View
              exiting={ROW_LEAVES}
              key={task.id}
              layout={ROW_MOVES}
            >
              <TaskRow
                actions={actions}
                completing={completing.has(task.id)}
                hasButtons
                hiddenTagId={tag.id}
                onShowButtons={showRowButtons}
                search=""
                selected={null}
                task={task}
                timeZone={timeZone}
                today={today}
              />
            </Animated.View>
          )),
        ]
  );

  return (
    <>
      <Animated.ScrollView
        className="bg-background flex-1"
        contentContainerStyle={{
          paddingBottom: 32 + (isNoticeShown ? UNDO_NOTICE_HEIGHT : 0),
        }}
        contentInset={{ bottom: titleRoom.bottomInset }}
        contentInsetAdjustmentBehavior="automatic"
        onContentSizeChange={(width, height) => {
          titleRoom.onContentSizeChange(width, height);
          if (height < paneHeight && drawnRows < rows.length) {
            setDrawnRows(drawnRows + MORE_ROWS);
          }
        }}
        onScroll={({ nativeEvent: scrolled }) => {
          const view = scrolled.layoutMeasurement.height;
          const toEnd =
            scrolled.contentSize.height - scrolled.contentOffset.y - view;
          if (toEnd < view && drawnRows < rows.length) {
            setDrawnRows(drawnRows + MORE_ROWS);
          }
        }}
        onScrollBeginDrag={() => rowShowingButtons.current?.close()}
        ref={scroll}
      >
        <View
          className="flex-row items-center gap-3 px-5 pt-2"
          onLayout={titleRoom.onTitleLayout}
        >
          <TagGlyph className="text-muted-foreground" size={24} tag={tag} />
          <Text
            accessibilityRole="header"
            className="font-sans-medium flex-1 text-[26px]"
          >
            {tag.name}
          </Text>
        </View>
        {hasFailed ? <LoadFailed tasks /> : null}
        {empty && !hasFailed ? (
          <Text className="text-muted-foreground px-8 pt-16 text-center">
            {empty}
          </Text>
        ) : null}
        {rows.slice(0, drawnRows)}
      </Animated.ScrollView>
      <ScrolledBar
        rightButtons={1}
        scrollRef={scroll}
        title={tag.name}
        titleBottom={titleRoom.titleBottom}
      />
      {undoNotice}
      <LeaveButton />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel={`New task tagged ${tag.name}`}
          icon="plus"
          onPress={() =>
            router.push({ params: { tagId: tag.id }, pathname: "/task/new" })
          }
        />
      </Stack.Toolbar>
    </>
  );
}
