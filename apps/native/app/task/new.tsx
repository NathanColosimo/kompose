import { useLocalSearchParams } from "expo-router";
import { NewTaskEditor } from "@/components/tasks/task-editor";
import { newTaskDraft } from "@/hooks/use-task-editor";
import { dayFromLink, timeFromLink } from "@/lib/link-params";

export default function NewTaskScreen() {
  const params = useLocalSearchParams<{
    dueDate?: string;
    /** Adds the task as a subtask of this one. */
    parentId?: string;
    startDate?: string;
    startTime?: string;
    tagId?: string;
    title?: string;
    without?: string;
  }>();
  const startDate = dayFromLink(params.startDate);
  return (
    <NewTaskEditor
      initialDraft={newTaskDraft({
        dueDate: dayFromLink(params.dueDate),
        startDate,
        startTime: startDate ? timeFromLink(params.startTime) : null,
        tagIds: params.tagId ? [params.tagId] : [],
      })}
      // A push reuses a page built ahead (the composer's warm-up, or a
      // press-in) with the push's params: the editor starts again from them.
      key={JSON.stringify(params)}
      parentTaskId={params.parentId ?? null}
      title={params.title}
      // A subtask can't repeat, so "daily" stays in its title.
      without={
        new Set([
          ...(params.without?.split(",") ?? []),
          ...(params.parentId ? ["repeat"] : []),
        ])
      }
    />
  );
}
