import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";
import { selectedTaskIdsAtom } from "@/components/tasks/task-selection";

/**
 * A month of days in a small sheet over the list, for the selected tasks:
 * "Pick date…" in their Schedule menu. No day is chosen; picking one moves
 * the tasks to it, ends selecting and closes the sheet.
 */
export default function PickDateScreen() {
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const [selected, setSelected] = useAtom(selectedTaskIdsAtom);
  const { tasksQuery, updateTask } = useTasks();
  const tasks = (tasksQuery.data ?? []).filter((task) =>
    selected?.has(task.id)
  );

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
