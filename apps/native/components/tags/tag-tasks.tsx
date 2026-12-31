import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { hasFailedToLoad } from "@kompose/state/failed-queries";
import { useTagTaskSectionsFromTasks } from "@kompose/state/hooks/use-tag-task-sections";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import React from "react";
import { View } from "react-native";
import Animated, { useAnimatedRef } from "react-native-reanimated";
import { LeaveButton } from "@/components/form/form";
import {
  TaskRows,
  tagListItems,
  useRowButtons,
  useTaskListActions,
} from "@/components/tasks/task-list-rows";
import type { TaskRowActions } from "@/components/tasks/task-row";
import { useTaskTicks } from "@/components/tasks/use-task-ticks";
import { LoadFailed } from "@/components/ui/load-failed";
import { ScrolledBar, useTitleRoom } from "@/components/ui/scrolled-bar";
import { Text } from "@/components/ui/text";
import { UNDO_NOTICE_HEIGHT } from "@/components/ui/undo-notice";
import { BAR_ICONS } from "@/lib/bar-icons";
import { usePaneSize } from "@/lib/layout";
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
  const tasksQuery = useTasksQuery();
  const items = tagListItems(
    useTagTaskSectionsFromTasks(tag.id, tasksQuery.data)
  );

  const { completing, isNoticeShown, markWorked, toggleDone, undoNotice } =
    useTaskTicks();
  const { moveTo, onDelete } = useTaskListActions();
  const { closeRowButtons, showRowButtons } = useRowButtons();

  const scroll = useAnimatedRef<Animated.ScrollView>();
  const [drawnRows, setDrawnRows] = React.useState(FIRST_ROWS);
  const { height: paneHeight } = usePaneSize();
  const titleRoom = useTitleRoom();

  const actions: TaskRowActions = {
    onDelete,
    onMoveTo: moveTo,
    onToggleDone: toggleDone,
    onWorked: markWorked,
  };

  const hasFailed = hasFailedToLoad(tasksQuery);
  let empty: string | null = null;
  if (tasksQuery.isLoading) {
    empty = "Loading tasks…";
  } else if (items.length === 0) {
    empty = "No tasks with this tag yet. Tap + to add one.";
  }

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
          if (height < paneHeight && drawnRows < items.length) {
            setDrawnRows(drawnRows + MORE_ROWS);
          }
        }}
        onScroll={({ nativeEvent: scrolled }) => {
          const view = scrolled.layoutMeasurement.height;
          const toEnd =
            scrolled.contentSize.height - scrolled.contentOffset.y - view;
          if (toEnd < view && drawnRows < items.length) {
            setDrawnRows(drawnRows + MORE_ROWS);
          }
        }}
        onScrollBeginDrag={closeRowButtons}
        ref={scroll}
      >
        <View
          className="flex-row items-center gap-3 px-5 pt-2"
          onLayout={titleRoom.onTitleLayout}
        >
          <TagGlyph size={24} tag={tag} />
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
        <TaskRows
          actions={actions}
          animates
          completing={completing}
          hasButtons
          hiddenTagId={tag.id}
          items={items}
          limit={drawnRows}
          onShowButtons={showRowButtons}
          search=""
          selected={null}
          today={today}
        />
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
          icon={BAR_ICONS.add}
          onPress={() =>
            router.push({ params: { tagId: tag.id }, pathname: "/task/new" })
          }
        />
      </Stack.Toolbar>
    </>
  );
}
