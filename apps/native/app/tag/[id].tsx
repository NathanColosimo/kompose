import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useLocalSearchParams } from "expo-router";
import React from "react";
import { TagEditor } from "@/components/tags/tag-editor";

/** An existing tag, opened as `/tag/<id>` from the Tasks tab's tag menu. */
export default function EditTagScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tagsQuery } = useTags();
  const found = tagsQuery.data?.find((candidate) => candidate.id === id);
  // The tag as last seen: a delete takes it out of the list while the sheet
  // is still sliding away, and the editor stays on screen until then.
  const [lastSeen, setLastSeen] = React.useState<TagSelect | undefined>(found);
  if (found && found !== lastSeen) {
    setLastSeen(found);
  }
  const tag = found ?? lastSeen;
  return tag ? <TagEditor tag={tag} /> : null;
}
