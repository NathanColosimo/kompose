import type {
  TaskSelectDecoded,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import {
  SCOPE_DIALOG_COPY,
  TASK_UPDATE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import { formatDuration } from "@kompose/state/temporal-utils";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import { CalendarDays, Clock } from "lucide-react-native";
import { useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { useAnimatedRef } from "react-native-reanimated";
import { Temporal } from "temporal-polyfill";
import { slotTasks } from "@/components/calendar/slot-tasks";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { searchTasks } from "@/components/tasks/task-search";
import { Icon } from "@/components/ui/icon";
import { NoResults } from "@/components/ui/no-results";
import { ScrolledBar } from "@/components/ui/scrolled-bar";
import { Text } from "@/components/ui/text";
import { askScope } from "@/lib/scope-alert";
import { formatShortDate, spokenDuration } from "@/lib/time-format";

type Row =
  | { heading: string; key: string; type: "heading" }
  | { key: string; task: TaskSelectDecoded; type: "task" };

/** A task as the list offers it: its title, then its length, due date and tags. */
function TaskChoice({
  isPastDue,
  onPress,
  task,
}: {
  isPastDue: boolean;
  onPress: () => void;
  task: TaskSelectDecoded;
}) {
  return (
    <Pressable
      accessibilityHint="Schedules it at the chosen time"
      accessibilityRole="button"
      className="gap-1 px-4 py-3 active:opacity-60"
      onPress={onPress}
    >
      <Text className="text-[17px] leading-[22px]" numberOfLines={2}>
        {task.title}
      </Text>
      <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
        <View className="flex-row items-center gap-1">
          <Icon as={Clock} className="text-muted-foreground" size={13} />
          <Text
            accessibilityLabel={spokenDuration(task.durationMinutes)}
            className="text-muted-foreground text-[13px]"
          >
            {formatDuration(task.durationMinutes)}
          </Text>
        </View>
        {task.dueDate ? (
          <View className="flex-row items-center gap-1">
            <Icon
              as={CalendarDays}
              className={
                isPastDue ? "text-destructive" : "text-muted-foreground"
              }
              size={13}
            />
            <Text
              className={`text-[13px] ${isPastDue ? "text-destructive" : "text-muted-foreground"}`}
            >
              {`Due ${formatShortDate(task.dueDate)}`}
            </Text>
          </View>
        ) : null}
        {task.tags.map((tag) => (
          <View className="max-w-full flex-row items-center gap-1" key={tag.id}>
            <TagGlyph className="text-muted-foreground" size={13} tag={tag} />
            <Text
              className="text-muted-foreground shrink text-[13px]"
              numberOfLines={1}
            >
              {tag.name}
            </Text>
          </View>
        ))}
      </View>
    </Pressable>
  );
}

/**
 * Puts a task that has no start time at a slot of the calendar. It lists
 * those tasks (`slotTasks`): what is overdue or for today, then the Inbox,
 * then what is dated later. A tap gives the task the slot's day and time,
 * keeping its length, and goes back to the calendar; back alone changes
 * nothing. The slot comes as `startDate` and `startTime`, as a new task's
 * does.
 */
export default function ScheduleTaskScreen() {
  const router = useRouter();
  const { startDate, startTime } = useLocalSearchParams<{
    startDate: string;
    startTime: string;
  }>();
  const day = Temporal.PlainDate.from(startDate);
  const time = Temporal.PlainTime.from(startTime);
  const today = useAtomValue(todayPlainDateAtom);
  const {
    tasksQuery: { data: tasks = [], isPending },
    updateTask: { mutate },
  } = useTasks();
  const [text, setText] = useState("");
  const list = useAnimatedRef<FlatList>();
  const query = text.trim();

  const offered = slotTasks(tasks, today);
  const section = (heading: string, of: TaskSelectDecoded[]): Row[] =>
    of.length > 0
      ? [
          { heading, key: heading, type: "heading" },
          ...of.map((task) => ({ key: task.id, task, type: "task" as const })),
        ]
      : [];
  const rows: Row[] = query
    ? searchTasks(
        [...offered.due, ...offered.inbox, ...offered.later],
        query
      ).todo.map((task) => ({ key: task.id, task, type: "task" }))
    : [
        ...section("Overdue and today", offered.due),
        ...section("Inbox", offered.inbox),
        ...section("Later", offered.later),
      ];

  const place = (task: TaskSelectDecoded) => {
    Haptics.selectionAsync().catch(() => undefined);
    const placeWith = (scope: UpdateScope) => {
      mutate({
        id: task.id,
        scope,
        task: { startDate: day, startTime: time },
      });
      router.back();
    };
    // A repeating task waits for its scope, as its drag on the calendar does.
    if (task.seriesMasterId) {
      askScope({
        message: SCOPE_DIALOG_COPY.saveTask.description,
        onPick: placeWith,
        options: TASK_UPDATE_SCOPE_OPTIONS,
        title: SCOPE_DIALOG_COPY.saveTask.title,
      });
      return;
    }
    placeWith("this");
  };

  let empty = (
    <View className="items-center px-8 pt-16">
      <Text className="font-sans-medium text-[20px]">Nothing unscheduled</Text>
      <Text className="text-muted-foreground pt-1 text-center text-[15px]">
        Every task still to do has a time.
      </Text>
    </View>
  );
  if (query) {
    empty = <NoResults message={`No unscheduled tasks match “${query}”`} />;
  } else if (isPending) {
    empty = <View />;
  }

  return (
    <>
      <Stack.SearchBar
        autoCapitalize="none"
        hideWhenScrolling={false}
        onCancelButtonPress={() => setText("")}
        onChangeText={(event) => setText(event.nativeEvent.text)}
        placeholder="Search tasks"
      />
      <FlatList
        contentContainerStyle={{ paddingBottom: 24 }}
        contentInsetAdjustmentBehavior="automatic"
        data={rows}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        keyExtractor={(row) => row.key}
        ListEmptyComponent={empty}
        ListHeaderComponent={
          <Text className="text-muted-foreground px-4 pt-2 text-[15px]">
            {day.toPlainDateTime(time).toLocaleString(undefined, {
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
              month: "short",
              weekday: "long",
            })}
          </Text>
        }
        ref={list}
        renderItem={({ item: row }) =>
          row.type === "heading" ? (
            <Text
              accessibilityRole="header"
              className="font-sans-medium px-4 pt-6 pb-1 text-[20px]"
            >
              {row.heading}
            </Text>
          ) : (
            <TaskChoice
              isPastDue={
                row.task.dueDate !== null &&
                Temporal.PlainDate.compare(row.task.dueDate, today) < 0
              }
              onPress={() => place(row.task)}
              task={row.task}
            />
          )
        }
      />
      <ScrolledBar scrollRef={list} />
    </>
  );
}
