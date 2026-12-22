import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";
import {
  selectedTaskIdsAtom,
  selectedTasksAtom,
} from "@/components/tasks/task-selection";

export default function PickDateScreen() {
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const [, setSelected] = useAtom(selectedTaskIdsAtom);
  const { updateTask } = useTasks();
  const tasks = useAtomValue(selectedTasksAtom);

  return (
    <View className="pb-2">
      <Stack.Screen
        options={{
          title:
            tasks.length === 1
              ? "Schedule 1 task"
              : `Schedule ${tasks.length} tasks`,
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
              task: { startDate },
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
