import { Redirect } from "expo-router";
import { useAtomValue } from "jotai";
import { EventEditor } from "@/components/calendar/event-editor";
import { eventEditorDraftAtom } from "@/hooks/use-event-editor";

export default function EventScreen() {
  const draft = useAtomValue(eventEditorDraftAtom);
  return draft ? (
    <EventEditor initialDraft={draft} />
  ) : (
    <Redirect href="/calendar" />
  );
}
