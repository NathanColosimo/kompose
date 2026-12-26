import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { useLocalSearchParams, useNavigation } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";
import { SheetClose } from "@/components/sheet-close";
import { selectedTaskIdsAtom } from "@/components/tasks/task-selection";

/** For the task with `id`, from its row's menu, or for the selected ones. */
export default function PickDateScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const navigation = useNavigation();
  const today = useAtomValue(todayPlainDateAtom);
  const [selected, setSelected] = useAtom(selectedTaskIdsAtom);
  const tasksQuery = useTasksQuery();
  const { updateTask, updateTaskOrAsk } = useTaskMutations();
  const tasks = (tasksQuery.data ?? []).filter((task) =>
    id ? task.id === id : selected?.has(task.id)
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
      <SheetClose label="Cancel" />
      <DayPicker
        onChange={(startDate) => {
          // One question can wait at a time, so tasks moved together don't ask.
          const send = id ? updateTaskOrAsk : updateTask.mutate;
          for (const task of tasks) {
            send({
              id: task.id,
              scope: "this",
              task: { startDate },
            });
          }
          setSelected(null);
          navigation.goBack();
        }}
        today={today}
        value={(id && tasks[0]?.startDate) || null}
      />
    </View>
  );
}
