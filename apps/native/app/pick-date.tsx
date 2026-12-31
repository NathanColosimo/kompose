import { changesForDay } from "@kompose/api/routers/task/presentation";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { getSystemTimeZone } from "@kompose/state/temporal-utils";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";
import { useSelectedTasks } from "@/components/tasks/task-selection";
import { BAR_ICONS } from "@/lib/bar-icons";
import { plural } from "@/lib/time-format";

/** For the task with `id`, from its row's menu, or for the selected ones. */
export default function PickDateScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const tasksQuery = useTasksQuery();
  const { updateTask, updateTaskOrAsk } = useTaskMutations();
  const { selectedTasks, setSelected } = useSelectedTasks(tasksQuery.data);
  const tasks = id
    ? (tasksQuery.data ?? []).filter((task) => task.id === id)
    : selectedTasks;

  return (
    <View className="pb-2">
      <Stack.Screen
        options={{
          title: `Schedule ${plural(tasks.length, "task")}`,
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Cancel"
          icon={BAR_ICONS.close}
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      <DayPicker
        onChange={(startDate) => {
          // One question can wait at a time, so tasks moved together don't ask.
          const send = id ? updateTaskOrAsk : updateTask.mutate;
          for (const task of tasks) {
            send({
              id: task.id,
              scope: "this",
              task: changesForDay(task, startDate, getSystemTimeZone()),
            });
          }
          setSelected(null);
          router.back();
        }}
        today={today}
        value={(id && tasks[0]?.startDate) || null}
      />
    </View>
  );
}
