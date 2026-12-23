import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";
import { selectedTaskIdsAtom } from "@/components/tasks/task-selection";
import { useSelectedTaskSaves } from "@/components/tasks/use-selected-task-saves";

export default function PickDateScreen() {
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const selected = useAtomValue(selectedTaskIdsAtom);
  const tasksQuery = useTasksQuery();
  const { updateSelected } = useSelectedTaskSaves();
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
          updateSelected("move", tasks, () => ({ startDate }));
          router.back();
        }}
        today={today}
        value={null}
      />
    </View>
  );
}
