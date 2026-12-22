import { Redirect } from "expo-router";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { NewEventEditor } from "@/components/calendar/event-editor";
import { TagEditor } from "@/components/tags/tag-editor";
import { NewTaskEditor } from "@/components/tasks/task-editor";
import { failedAddAtom } from "@/lib/failed-add";

/** A task, an event or a tag that couldn't be added, as it was typed. */
export default function FailedAddScreen() {
  // Kept as the page opened: a second failed add opens a second page.
  const [typed] = useState(useAtomValue(failedAddAtom));
  if (!typed) {
    return <Redirect href="/" />;
  }
  if (typed.kind === "tag") {
    return <TagEditor tag={null} typed={typed.draft} />;
  }
  return typed.kind === "task" ? (
    <NewTaskEditor {...typed} />
  ) : (
    <NewEventEditor {...typed} />
  );
}
