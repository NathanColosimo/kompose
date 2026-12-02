import { Redirect } from "expo-router";
import { useAtomValue } from "jotai";
import {
  EventEditor,
  NewEventEditor,
} from "@/components/calendar/event-editor";
import { eventEditorDraftAtom } from "@/hooks/use-event-editor";

/**
 * The event sheet, for a new event or an existing one. Whoever opens it
 * sets `eventEditorDraftAtom` first; opened with nothing set (from a link,
 * say), it goes to the calendar.
 */
export default function EventScreen() {
  const draft = useAtomValue(eventEditorDraftAtom);
  if (!draft) {
    return <Redirect href="/calendar" />;
  }
  // Only a new event's title is read, so only its sheet loads the model.
  return draft.mode === "create" ? (
    <NewEventEditor initialDraft={draft} />
  ) : (
    <EventEditor initialDraft={draft} />
  );
}
