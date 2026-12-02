import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { resolveTaskRecurrenceForEditor } from "@kompose/state/task-recurrence";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import React from "react";
import { ActivityIndicator, View } from "react-native";
import { TaskEditor } from "@/components/tasks/task-editor";
import { Text } from "@/components/ui/text";
import { draftFromTask } from "@/hooks/use-task-editor";

/** An existing task, opened as `/task/<id>`. */
export default function EditTaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { tasksQuery } = useTasks();
  const tasks = tasksQuery.data ?? [];
  const found = tasks.find((candidate) => candidate.id === id);
  // The task as last seen: a delete takes it out of the list while the
  // sheet is still sliding away, and the editor stays on screen until then.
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
        <Stack.Screen options={{ title: "" }} />
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button
            accessibilityLabel="Close"
            icon="xmark"
            onPress={() => router.back()}
          />
        </Stack.Toolbar>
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

  const editing = {
    ...task,
    recurrence: resolveTaskRecurrenceForEditor(task, tasks),
  };
  return <TaskEditor initialDraft={draftFromTask(editing)} task={editing} />;
}
