import { isLockedOut } from "@kompose/state/errors";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { resolveTaskRecurrenceForEditor } from "@kompose/state/task-recurrence";
import { useLocalSearchParams } from "expo-router";
import { NoEditor } from "@/components/form/no-editor";
import { TaskEditor } from "@/components/tasks/task-editor";
import { useKeptState } from "@/hooks/use-kept-state";
import { draftFromTask } from "@/hooks/use-task-editor";

export default function EditTaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const tasksQuery = useTasksQuery({
    // A page that came back without a connection has nothing to pull.
    refetchInterval: ({ state }) =>
      state.data || isLockedOut(state.error) ? false : 3000,
  });
  const tasks = tasksQuery.data ?? [];
  const found = tasks.find((candidate) => candidate.id === id);
  // The task as last seen: a delete takes it out of the list while the
  // page is still sliding away, and the editor stays on screen until then.
  const [lastSeen, setLastSeen] = useKeptState("task", found);
  if (found && found !== lastSeen) {
    setLastSeen(found);
  }
  const task = found ?? lastSeen;

  if (!task) {
    return (
      <NoEditor
        isLate={tasksQuery.isFetched}
        problem={tasksQuery.data ? "This task no longer exists." : null}
      />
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
