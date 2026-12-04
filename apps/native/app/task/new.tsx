import { useLocalSearchParams } from "expo-router";
import { Temporal } from "temporal-polyfill";
import { TaskEditor } from "@/components/tasks/task-editor";
import { newTaskDraft } from "@/hooks/use-task-editor";

/**
 * A new task. Opens as `/task/new`; `startDate`, `dueDate` (YYYY-MM-DD) and
 * `startTime` (HH:MM) fill those fields in, and none of them makes an
 * inbox task.
 */
export default function NewTaskScreen() {
  const params = useLocalSearchParams<{
    dueDate?: string;
    startDate?: string;
    startTime?: string;
  }>();
  const startDate = params.startDate
    ? Temporal.PlainDate.from(params.startDate)
    : null;
  return (
    <TaskEditor
      initialDraft={newTaskDraft({
        dueDate: params.dueDate
          ? Temporal.PlainDate.from(params.dueDate)
          : null,
        startDate,
        startTime:
          startDate && params.startTime
            ? Temporal.PlainTime.from(params.startTime)
            : null,
      })}
      task={null}
    />
  );
}
