import type { Task, UpdateScope } from "@kompose/api/routers/task/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { slotTasks } from "@kompose/state/slot-tasks";
import { searchTasks } from "@kompose/state/task-search";
import { formatDuration } from "@kompose/state/temporal-utils";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import { CalendarClock, CalendarDays, Clock } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { useAnimatedRef } from "react-native-reanimated";
import type { SearchBarCommands } from "react-native-screens";
import { Temporal } from "temporal-polyfill";
import { LeaveButton } from "@/components/form/form";
import { TaskDetail, tagDetails } from "@/components/tasks/task-row";
import { TaskSectionHeading } from "@/components/tasks/task-section-heading";
import { Icon } from "@/components/ui/icon";
import { NoResults } from "@/components/ui/no-results";
import { ScrolledBar } from "@/components/ui/scrolled-bar";
import { Text } from "@/components/ui/text";
import { useHeldPress } from "@/hooks/use-held-press";
import { useKeptState } from "@/hooks/use-kept-state";
import { selectionHaptic } from "@/lib/haptics";
import { dayFromLink, timeFromLink } from "@/lib/link-params";
import { askTaskSaveScope } from "@/lib/scope-alert";
import { formatShortDate, spokenDuration } from "@/lib/time-format";

const SLOT_LINE_PT = 32;

type Row =
  | { count: number; heading: string; key: string; type: "heading" }
  | { key: string; task: Task; type: "task" };

function TaskChoice({
  isPastDue,
  onPress,
  task,
}: {
  isPastDue: boolean;
  onPress: () => void;
  task: Task;
}) {
  const held = useHeldPress();
  return (
    <Pressable
      accessibilityHint="Schedules it at the chosen time"
      accessibilityRole="button"
      className={`gap-1 px-4 py-3 ${held.isHeld ? "opacity-60" : "active:opacity-60"}`}
      onPress={() => {
        held.hold();
        onPress();
      }}
    >
      <Text className="text-[17px] leading-[22px]" numberOfLines={2}>
        {task.title}
      </Text>
      <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
        <TaskDetail icon={Clock} label={spokenDuration(task.durationMinutes)}>
          {formatDuration(task.durationMinutes)}
        </TaskDetail>
        {task.dueDate ? (
          <TaskDetail danger={isPastDue} icon={CalendarDays}>
            {`Due ${formatShortDate(task.dueDate)}`}
          </TaskDetail>
        ) : null}
        {tagDetails(task.tags, "")}
      </View>
    </Pressable>
  );
}

function ScheduleTask({
  day,
  time,
}: {
  day: Temporal.PlainDate;
  time: Temporal.PlainTime;
}) {
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const { data: tasks = [], isPending } = useTasksQuery();
  const { updateTaskOrAsk } = useTaskMutations();
  const [text, setText] = useKeptState("search", "");
  const bar = useRef<SearchBarCommands>(null);
  const [first] = useState(text);
  useEffect(() => {
    if (!first) {
      return;
    }
    // iOS draws the bar a frame after the page, with no text, and on a wide
    // window as a button until it is focused.
    const frame = requestAnimationFrame(() => {
      bar.current?.setText(first);
      bar.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [first]);
  const list = useAnimatedRef<FlatList>();
  const headerHeight = useHeaderHeight();
  const query = text.trim();

  const offered = slotTasks(tasks, today);
  const section = (heading: string, of: Task[]): Row[] =>
    of.length > 0
      ? [
          { count: of.length, heading, key: heading, type: "heading" },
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

  const place = (task: Task) => {
    selectionHaptic();
    const placeWith = (scope: UpdateScope) => {
      updateTaskOrAsk({
        id: task.id,
        scope,
        task: { startDate: day, startTime: time },
      });
      router.back();
    };
    // A repeating task waits for its scope, as its drag on the calendar does.
    if (task.seriesMasterId) {
      askTaskSaveScope(placeWith);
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
    empty = (
      <NoResults
        message={`No unscheduled tasks match “${query}”`}
        pinned={SLOT_LINE_PT}
      />
    );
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
        ref={bar}
      />
      <FlatList
        contentContainerStyle={{ paddingBottom: 24, paddingTop: SLOT_LINE_PT }}
        contentInsetAdjustmentBehavior="automatic"
        data={rows}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        keyExtractor={(row) => row.key}
        ListEmptyComponent={empty}
        ref={list}
        renderItem={({ item: row }) =>
          row.type === "heading" ? (
            <TaskSectionHeading count={row.count} title={row.heading} />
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
      <ScrolledBar pinned={SLOT_LINE_PT} scrollRef={list} />
      <LeaveButton />
      <View
        className="absolute inset-x-0 flex-row items-center gap-1.5 px-4"
        pointerEvents="none"
        style={{ height: SLOT_LINE_PT, top: headerHeight }}
      >
        <Icon as={CalendarClock} className="text-muted-foreground" size={15} />
        <Text className="shrink text-[15px]" numberOfLines={1}>
          {day.toPlainDateTime(time).toLocaleString(undefined, {
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
            month: "short",
            weekday: "long",
          })}
        </Text>
      </View>
    </>
  );
}

/** Only a link from outside the app comes without a slot. */
export default function ScheduleTaskScreen() {
  const params = useLocalSearchParams<{
    startDate?: string;
    startTime?: string;
  }>();
  const day = dayFromLink(params.startDate);
  const time = timeFromLink(params.startTime);
  return day && time ? (
    <ScheduleTask day={day} time={time} />
  ) : (
    <Redirect href="/calendar" />
  );
}
