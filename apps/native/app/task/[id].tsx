import { hasFailedToLoad } from "@kompose/state/failed-queries";
import { useTask } from "@kompose/state/hooks/use-tasks";
import { draftFromTask } from "@kompose/state/task-reading";
import { useLocalSearchParams } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { LeaveButton } from "@/components/form/form";
import { TaskEditor } from "@/components/tasks/task-editor";
import { LoadFailed } from "@/components/ui/load-failed";
import { Text } from "@/components/ui/text";
import { useLastSeen } from "@/hooks/use-last-seen";

export default function EditTaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const taskQuery = useTask(id);
  const task = useLastSeen(taskQuery.data);

  if (!task && hasFailedToLoad(taskQuery)) {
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
          {taskQuery.isPending ? (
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

  return (
    <TaskEditor initialDraft={draftFromTask(task)} key={task.id} task={task} />
  );
}
