import { useLocalSearchParams } from "expo-router";
import { Temporal } from "temporal-polyfill";
import { NewTaskEditor } from "@/components/tasks/task-editor";
import { newTaskDraft } from "@/hooks/use-task-editor";

/**
 * A new task. Opens as `/task/new`; `startDate`, `dueDate` (YYYY-MM-DD),
 * `startTime` (HH:MM) and `tagId` fill those fields in, and no dates make
 * an inbox task. The composer's expand button also passes `title`, what
 * was typed there, and `without`, the parts taken off its reading, joined
 * with commas.
 */
export default function NewTaskScreen() {
  const params = useLocalSearchParams<{
    dueDate?: string;
    startDate?: string;
    startTime?: string;
    tagId?: string;
    title?: string;
    without?: string;
  }>();
  const startDate = params.startDate
    ? Temporal.PlainDate.from(params.startDate)
    : null;
  return (
    <NewTaskEditor
      initialDraft={newTaskDraft({
        dueDate: params.dueDate
          ? Temporal.PlainDate.from(params.dueDate)
          : null,
        startDate,
        startTime:
          startDate && params.startTime
            ? Temporal.PlainTime.from(params.startTime)
            : null,
        tagIds: params.tagId ? [params.tagId] : [],
      })}
      title={params.title}
      without={new Set(params.without?.split(","))}
    />
  );
}
