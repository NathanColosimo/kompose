import { changesForDay } from "@kompose/api/routers/task/presentation";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useSaveTogether } from "@kompose/state/hooks/use-save-together";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { getSystemTimeZone } from "@kompose/state/temporal-utils";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue } from "jotai";
import { View } from "react-native";
import { DayPicker } from "@/components/form/day-picker";
import { selectedTaskIdsAtom } from "@/components/tasks/task-selection";

export default function PickDateScreen() {
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const [selected, setSelected] = useAtom(selectedTaskIdsAtom);
  const tasksQuery = useTasksQuery();
  const { updateTogether } = useSaveTogether();
  // What is done stays on its day.
  const tasks = (tasksQuery.data ?? []).filter(
    (task) => selected?.has(task.id) && task.status !== "done"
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
          setSelected(null);
          updateTogether("move", tasks, (task) =>
            changesForDay(task, startDate, getSystemTimeZone())
          );
          router.back();
        }}
        today={today}
        value={null}
      />
    </View>
  );
}
