import { TagEditor } from "@/components/tags/tag-editor";

/** A new tag, opened as `/tag/new`. */
export default function NewTagScreen() {
  return <TagEditor tag={null} />;
}
