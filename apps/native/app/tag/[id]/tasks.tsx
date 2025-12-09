import { useTags } from "@kompose/state/hooks/use-tags";
import { useLocalSearchParams } from "expo-router";
import { TagTasks } from "@/components/tags/tag-tasks";

export default function TagTasksScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tagsQuery } = useTags();
  const tag = tagsQuery.data?.find((candidate) => candidate.id === id);
  return tag ? <TagTasks tag={tag} /> : null;
}
