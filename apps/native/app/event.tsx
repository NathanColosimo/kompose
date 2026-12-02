import { Redirect } from "expo-router";
import { useAtomValue } from "jotai";
import { EventEditor } from "@/components/calendar/event-editor";
import { eventEditorDraftAtom } from "@/hooks/use-event-editor";

/**
 * The event sheet, for a new event or an existing one. Whoever opens it
 * sets `eventEditorDraftAtom` first; opened with nothing set (from a link,
 * say), it goes to the calendar.
 */
export default function EventScreen() {
  const draft = useAtomValue(eventEditorDraftAtom);
  return draft ? (
    <EventEditor initialDraft={draft} />
  ) : (
    <Redirect href="/calendar" />
  );
}
