import { changesForDay } from "@kompose/api/routers/task/presentation";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { getSystemTimeZone } from "@kompose/state/temporal-utils";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";
import { useSelectedTasks } from "@/components/tasks/task-selection";
import { plural } from "@/lib/time-format";

export default function PickDateScreen() {
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const tasksQuery = useTasksQuery();
  const { updateTask } = useTaskMutations();
  const { selectedTasks: tasks, setSelected } = useSelectedTasks(
    tasksQuery.data
  );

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
          icon="xmark"
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      <DayPicker
        onChange={(startDate) => {
          for (const task of tasks) {
            updateTask.mutate({
              id: task.id,
              scope: "this",
              task: changesForDay(task, startDate, getSystemTimeZone()),
            });
          }
          setSelected(null);
          router.back();
        }}
        today={today}
        value={null}
      />
    </View>
  );
}
