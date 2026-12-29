import { Redirect, useLocalSearchParams, useRoute } from "expo-router";
import { useAtomValue } from "jotai";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
import {
  EventEditor,
  NewEventEditor,
} from "@/components/calendar/event-editor";
import { eventEditorDraftAtom, useLatestDraft } from "@/hooks/use-event-editor";
import { useKeptState } from "@/hooks/use-kept-state";
import { withoutFromLink } from "@/lib/link-params";

export default function EventScreen() {
  const pressed = useAtomValue(eventEditorDraftAtom);
  const params = useLocalSearchParams<{ title?: string; without?: string }>();
  // Built ahead of its press, the page shows whichever event is pressed. Once
  // open it keeps its event: another event's draft is set before that page
  // takes this one's place, which "Discard changes?" may stop. Its own
  // event's changes still come.
  const [own, setOwn] = useKeptState<EventDraft | null>("event", null);
  const draft = useLatestDraft(own ?? pressed);
  if (!useRoute().isPreloaded && draft !== own) {
    setOwn(draft);
  }
  if (!draft) {
    return <Redirect href="/calendar" />;
  }
  // Only a new event's title is read, so only its page loads the model.
  return draft.mode === "create" ? (
    <NewEventEditor
      initialDraft={draft}
      title={params.title}
      without={withoutFromLink(params.without)}
    />
  ) : (
    <EventEditor initialDraft={draft} />
  );
}
