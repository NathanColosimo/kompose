import type { Task } from "@kompose/api/routers/task/contract";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { resolveTaskRecurrenceForEditor } from "@kompose/state/task-recurrence";
import { useLocalSearchParams } from "expo-router";
import React from "react";
import { ActivityIndicator, View } from "react-native";
import { TaskEditor } from "@/components/tasks/task-editor";
import { Text } from "@/components/ui/text";
import type { TaskEdits } from "@/hooks/use-task-editor";
import { draftFromTask } from "@/hooks/use-task-editor";

export default function EditTaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EditTask id={id} />;
}

export function EditTask({ edits, id }: { edits?: TaskEdits; id: string }) {
  const tasksQuery = useTasksQuery();
  const tasks = tasksQuery.data ?? [];
  const found = tasks.find((candidate) => candidate.id === id);
  // The task as last seen: a delete takes it out of the list while the
  // page is still sliding away, and the editor stays on screen until then.
  const [lastSeen, setLastSeen] = React.useState<Task | undefined>(found);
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

  const editing = {
    ...task,
    recurrence: resolveTaskRecurrenceForEditor(task, tasks),
  };
  // A page built for one task and pushed for another (see `prefetchPage`)
  // starts again from the other's draft.
  return (
    <TaskEditor
      edits={edits}
      initialDraft={draftFromTask(editing)}
      key={task.id}
      task={editing}
    />
  );
}
