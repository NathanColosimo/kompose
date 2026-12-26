import { Redirect } from "expo-router";
import { useAtomValue } from "jotai";
import { useState } from "react";
import {
  EventEditor,
  NewEventEditor,
} from "@/components/calendar/event-editor";
import { NewTaskEditor } from "@/components/tasks/task-editor";
import { failedSaveAtom } from "@/lib/failed-save";
import { EditTask } from "./task/[id]";

/** A task or an event that couldn't be saved, as it was typed. */
export default function FailedSaveScreen() {
  // Kept as the page opened: a second failed save opens a second page.
  const [typed] = useState(useAtomValue(failedSaveAtom));
  switch (typed?.kind) {
    case "event":
      return <NewEventEditor {...typed} />;
    case "event edit":
      return <EventEditor {...typed} />;
    case "task":
      return <NewTaskEditor {...typed} />;
    case "task edit":
      return <EditTask {...typed} />;
    default:
      return <Redirect href="/" />;
  }
}
