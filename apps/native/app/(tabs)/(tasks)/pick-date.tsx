import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue } from "jotai";
import { View } from "react-native";
import { uuidv7 } from "uuidv7";
import { DayPicker } from "@/components/form/day-picker";
import { selectedTaskIdsAtom } from "@/components/tasks/task-selection";

export default function PickDateScreen() {
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const [selected, setSelected] = useAtom(selectedTaskIdsAtom);
  const tasksQuery = useTasksQuery();
  const { updateTask } = useTaskMutations();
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
          const offersUndo = uuidv7();
          for (const task of tasks) {
            updateTask.mutate({
              id: task.id,
              offersUndo,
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
