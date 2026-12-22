import { Redirect, useLocalSearchParams, useRoute } from "expo-router";
import { useAtomValue } from "jotai";
import { useEffect } from "react";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
import {
  EventEditor,
  NewEventEditor,
} from "@/components/calendar/event-editor";
import { eventEditorDraftAtom } from "@/hooks/use-event-editor";
import { useKeptState } from "@/hooks/use-kept-state";

function isSameEvent(a: EventDraft | null, b: EventDraft | null) {
  return a?.mode === "edit" && b?.mode === "edit" && a.eventId === b.eventId;
}

export default function EventScreen() {
  const latest = useAtomValue(eventEditorDraftAtom);
  const params = useLocalSearchParams<{ title?: string; without?: string }>();
  // Built ahead of its press, the page shows whichever event is pressed.
  // Once open it keeps its event: a press on another sets that one's draft
  // before its page takes this one's place, which "Discard changes?" may
  // stop. Its own event's changes (an invitation answered) still come.
  const [own, setOwn] = useKeptState<EventDraft | null>("event", null);
  const draft = own && !isSameEvent(latest, own) ? own : latest;
  const isOpen = !useRoute().isPreloaded;
  useEffect(() => {
    if (isOpen) {
      setOwn(draft);
    }
  }, [draft, isOpen, setOwn]);
  if (!draft) {
    return <Redirect href="/calendar" />;
  }
  // Only a new event's title is read, so only its page loads the model. A
  // page built for one event and pushed for another (see `prefetchPage`)
  // starts again from the other's draft.
  return draft.mode === "create" ? (
    <NewEventEditor
      initialDraft={draft}
      title={params.title}
      without={new Set(params.without?.split(","))}
    />
  ) : (
    <EventEditor initialDraft={draft} key={draft.eventId} />
  );
}
