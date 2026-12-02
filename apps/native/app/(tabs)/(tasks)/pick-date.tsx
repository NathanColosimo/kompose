import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue } from "jotai";
import { View } from "react-native";
import { selectedTaskIdsAtom } from "@/components/tasks/task-selection";
import { useColor } from "@/hooks/use-color";
import { useColorScheme } from "@/lib/color-scheme-context";
import { dateToPlainDate, plainDateToDate } from "@/lib/time-format";

/**
 * The iOS calendar in a small sheet over the list, for the selected tasks:
 * "Pick date…" in their Schedule menu. Picking a day moves them to it,
 * ends selecting and closes the sheet.
 */
export default function PickDateScreen() {
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const [selected, setSelected] = useAtom(selectedTaskIdsAtom);
  const { tasksQuery, updateTask } = useTasks();
  const { colorScheme } = useColorScheme();
  const accentColor = useColor("foreground");
  const tasks = (tasksQuery.data ?? []).filter((task) =>
    selected?.has(task.id)
  );

  return (
    <View className="px-2 pb-4">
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
      <DateTimePicker
        accentColor={accentColor}
        display="inline"
        mode="date"
        onValueChange={(_event, picked) => {
          const startDate = dateToPlainDate(picked);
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
        themeVariant={colorScheme}
        value={plainDateToDate(today)}
      />
    </View>
  );
}
