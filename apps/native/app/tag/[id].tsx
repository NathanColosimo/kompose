import { useTags } from "@kompose/state/hooks/use-tags";
import { useLocalSearchParams } from "expo-router";
import { TagEditor } from "@/components/tags/tag-editor";
import { useLastSeen } from "@/hooks/use-last-seen";

export default function EditTagScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tagsQuery } = useTags();
  const tag = useLastSeen(
    tagsQuery.data?.find((candidate) => candidate.id === id)
  );
  return tag ? <TagEditor tag={tag} /> : null;
}
