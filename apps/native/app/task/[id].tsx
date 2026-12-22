import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { taskById } from "@kompose/api/routers/task/occurrences";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import { useLocalSearchParams } from "expo-router";
import { useAtomValue } from "jotai";
import React from "react";
import { ActivityIndicator, View } from "react-native";
import { TaskEditor } from "@/components/tasks/task-editor";
import { Text } from "@/components/ui/text";
import { draftFromTask } from "@/hooks/use-task-editor";

export default function EditTaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const tasksQuery = useAtomValue(tasksQueryAtom);
  const snapshot = tasksQuery.data;
  const found = React.useMemo(
    () => snapshot && taskById(snapshot, id),
    [snapshot, id]
  );
  // The task as last seen: a delete takes it out of the list while the
  // page is still sliding away, and the editor stays on screen until then.
  const [lastSeen, setLastSeen] = React.useState<TaskSelectDecoded | undefined>(
    found
  );
  if (found && found !== lastSeen) {
    setLastSeen(found);
  }
  const task = found ?? lastSeen;

  if (!task) {
    return (
      <View className="flex-1 items-center justify-center p-6">
        {tasksQuery.isPending ? (
          <ActivityIndicator />
        ) : (
          <Text className="text-muted-foreground text-center">
            This task no longer exists.
          </Text>
        )}
      </View>
    );
  }

  // A page built for one task and pushed for another (see `prefetchPage`)
  // starts again from the other's draft.
  return (
    <TaskEditor initialDraft={draftFromTask(task)} key={task.id} task={task} />
  );
}
