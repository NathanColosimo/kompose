import type { Task } from "@kompose/api/routers/task/contract";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import { hasFailedToLoad } from "@kompose/state/failed-queries";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import React from "react";
import { ActivityIndicator, View } from "react-native";
import { LeaveButton } from "@/components/form/form";
import { TaskEditor } from "@/components/tasks/task-editor";
import { LoadFailed } from "@/components/ui/load-failed";
import { Text } from "@/components/ui/text";
import { draftFromTask } from "@/hooks/use-task-editor";

export default function EditTaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const tasksQuery = useTasksQuery();
  const tasks = tasksQuery.data ?? [];
  const queryClient = useQueryClient();
  const found =
    tasks.find((candidate) => candidate.id === id) ??
    // A day far from today, which only the calendar read.
    queryClient
      .getQueriesData<Task[]>({ queryKey: TASKS_QUERY_KEY })
      .flatMap(([, listed = []]) => listed)
      .find((candidate) => candidate.id === id);
  // The task as last seen: a delete takes it out of the list while the
  // page is still sliding away, and the editor stays on screen until then.
  const [lastSeen, setLastSeen] = React.useState<Task | undefined>(found);
  if (found && found !== lastSeen) {
    setLastSeen(found);
  }
  const task = found ?? lastSeen;

  if (!task && hasFailedToLoad(tasksQuery)) {
    return (
      <>
        <LeaveButton />
        <LoadFailed className="flex-1 justify-center pt-0" tasks />
      </>
    );
  }
  if (!task) {
    return (
      <>
        <LeaveButton />
        <View className="flex-1 items-center justify-center p-6">
          {tasksQuery.isPending ? (
            <ActivityIndicator />
          ) : (
            <Text className="text-muted-foreground text-center">
              This task no longer exists.
            </Text>
          )}
        </View>
      </>
    );
  }

  // A page built for one task and pushed for another (see `prefetchPage`)
  // starts again from the other's draft.
  return (
    <TaskEditor initialDraft={draftFromTask(task)} key={task.id} task={task} />
  );
}
