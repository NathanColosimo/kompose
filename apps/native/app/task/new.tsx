import { useLocalSearchParams } from "expo-router";
import { NewTaskEditor } from "@/components/tasks/task-editor";
import { newTaskDraft } from "@/hooks/use-task-editor";
import { dayFromLink, timeFromLink } from "@/lib/link-params";

export default function NewTaskScreen() {
  const params = useLocalSearchParams<{
    dueDate?: string;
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
      title={params.title}
      without={new Set(params.without?.split(","))}
    />
  );
}
