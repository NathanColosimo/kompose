import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { resolveTaskRecurrenceForEditor } from "@kompose/state/task-recurrence";
import { useIsFocused, useLocalSearchParams } from "expo-router";
import React from "react";
import { ActivityIndicator, View } from "react-native";
import { LeaveButton } from "@/components/form/form";
import { TaskEditor } from "@/components/tasks/task-editor";
import { Text } from "@/components/ui/text";
import { draftFromTask } from "@/hooks/use-task-editor";

export default function EditTaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tasksQuery } = useTasks();
  const tasks = tasksQuery.data ?? [];
  const found = tasks.find((candidate) => candidate.id === id);
  const isFocused = useIsFocused();
  // The task as last seen: a delete takes it out of the list while the
  // page is still sliding away, and the editor stays on screen until then.
  // A page in front again whose task is gone, such as a subtask whose parent
  // was deleted from a page over it, says so instead.
  const [lastSeen, setLastSeen] = React.useState<TaskSelectDecoded | undefined>(
    found
  );
  if (found && found !== lastSeen) {
    setLastSeen(found);
  }
  const task = found ?? (isFocused ? undefined : lastSeen);

  if (!task) {
    return (
      <View className="flex-1 items-center justify-center p-6">
        {/* The inspector's first page has no Back of its own. */}
        <LeaveButton />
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
  // A page built for one task and pushed for another (see `prefetchPage`)
  // starts again from the other's draft.
  return (
    <TaskEditor
      initialDraft={draftFromTask(editing)}
      key={task.id}
      task={editing}
    />
  );
}
