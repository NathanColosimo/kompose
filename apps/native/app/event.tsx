import { Redirect, useLocalSearchParams } from "expo-router";
import { useAtomValue } from "jotai";
import { useState } from "react";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
import {
  EventEditor,
  NewEventEditor,
} from "@/components/calendar/event-editor";
import { eventEditorDraftAtom } from "@/hooks/use-event-editor";
import { useIsInInspector } from "@/lib/layout";

function isSameEvent(a: EventDraft | null, b: EventDraft | null) {
  return a?.mode === "edit" && b?.mode === "edit" && a.eventId === b.eventId;
}

export default function EventScreen() {
  const latest = useAtomValue(eventEditorDraftAtom);
  const params = useLocalSearchParams<{ title?: string; without?: string }>();
  // In the inspector the page keeps its event: another event's draft is set
  // before that page takes this one's place, which "Discard changes?" may
  // stop. Its own event's changes (an invitation answered) still come.
  const [draft, setDraft] = useState(latest);
  const followsLatest = !useIsInInspector() || isSameEvent(latest, draft);
  if (followsLatest && latest !== draft) {
    setDraft(latest);
  }
  if (!draft) {
    return <Redirect href="/calendar" />;
  }
  // Only a new event's title is read, so only its page loads the model. A
  // page built for one event and pushed for another (see `prefetchPage`)
  // starts again from the other's draft.
  return draft.mode === "create" ? (
    <NewEventEditor
      edits={params.title ? { summary: params.title } : {}}
      initialDraft={draft}
      without={new Set(params.without?.split(","))}
    />
  ) : (
    <EventEditor initialDraft={draft} key={draft.eventId} />
  );
}
