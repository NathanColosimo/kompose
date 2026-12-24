import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { useRouter } from "expo-router";
import { useAtom, useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";
import { SheetBar } from "@/components/sheet-bar";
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
      <SheetBar
        closeLabel="Cancel"
        onClose={router.back}
        title={
          tasks.length === 1
            ? "Schedule 1 task"
            : `Schedule ${tasks.length} tasks`
        }
      />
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
