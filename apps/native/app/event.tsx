import { Redirect, useLocalSearchParams } from "expo-router";
import { useAtomValue } from "jotai";
import { useState } from "react";
import {
  EventEditor,
  NewEventEditor,
} from "@/components/calendar/event-editor";
import { eventEditorDraftAtom } from "@/hooks/use-event-editor";

/**
 * The event page, for a new event or an existing one. Whoever opens it
 * sets `eventEditorDraftAtom` first; opened with nothing set (from a link,
 * say), it goes to the calendar. The composer's expand button also passes
 * `title`, what was typed there, and `without`, the parts taken off its
 * reading, joined with commas.
 */
export default function EventScreen() {
  const latest = useAtomValue(eventEditorDraftAtom);
  const params = useLocalSearchParams<{ title?: string; without?: string }>();
  // The page keeps the event it opened on. Another event opened in the
  // workspace's inspector sets the draft before this page is asked to give
  // way, and one with unsaved changes can stay. It takes changes to its own
  // event (the answer to an invitation).
  const [opened] = useState(latest);
  const draft =
    latest === opened ||
    (latest?.mode === "edit" &&
      opened?.mode === "edit" &&
      latest.eventId === opened.eventId)
      ? latest
      : opened;
  if (!draft) {
    return <Redirect href="/calendar" />;
  }
  // Only a new event's title is read, so only its page loads the model.
  return draft.mode === "create" ? (
    <NewEventEditor
      initialDraft={draft}
      title={params.title}
      without={new Set(params.without?.split(","))}
    />
  ) : (
    <EventEditor initialDraft={draft} />
  );
}
