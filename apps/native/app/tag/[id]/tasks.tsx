import { useTags } from "@kompose/state/hooks/use-tags";
import { useLocalSearchParams } from "expo-router";
import { TagTasks } from "@/components/tags/tag-tasks";
import { useLastSeen } from "@/hooks/use-last-seen";

export default function TagTasksScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tagsQuery } = useTags();
  const tag = useLastSeen(
    tagsQuery.data?.find((candidate) => candidate.id === id)
  );
  return tag ? <TagTasks tag={tag} /> : null;
}
