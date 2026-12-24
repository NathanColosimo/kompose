import { timezoneAtom } from "@kompose/state/atoms/current-date";
import type { CalendarIdentifier } from "@kompose/state/atoms/visible-calendars";
import { errorMessage, isLockedOut } from "@kompose/state/errors";
import { skipToken, useQuery } from "@tanstack/react-query";
import { Redirect, useLocalSearchParams, useRoute } from "expo-router";
import { useAtomValue } from "jotai";
import type {
  CreateEventDraft,
  EventDraft,
} from "@/components/calendar/calendar-editor-types";
import {
  EventEditor,
  NewEventEditor,
} from "@/components/calendar/event-editor";
import { NoEditor } from "@/components/form/no-editor";
import { draftFromEvent, eventEditorDraftAtom } from "@/hooks/use-event-editor";
import { useKeptState, useStoredState } from "@/hooks/use-kept-state";
import { orpc } from "@/utils/orpc";

/** What brings the page back at a start: a new event's slot, or whose event. */
type EventSource =
  CreateEventDraft | (CalendarIdentifier & { eventId: string; mode: "edit" });

function isSameEvent(a: EventDraft | null, b: EventDraft | null) {
  return a?.mode === "edit" && b?.mode === "edit" && a.eventId === b.eventId;
}

/** The draft of a page that came back without one. */
function useDraftAgain(source: EventSource | null) {
  const timeZone = useAtomValue(timezoneAtom);
  const {
    data: event,
    error,
    isFetched,
  } = useQuery({
    queryFn:
      source?.mode === "edit"
        ? () => orpc.googleCal.events.get(source)
        : skipToken,
    queryKey: ["event-again", source],
    // Without a connection, or while Google fails, the page waits.
    refetchInterval: ({ state }) =>
      state.data || isLockedOut(state.error) ? false : 3000,
  });
  if (source?.mode !== "edit") {
    return { draft: source, isLate: false, problem: null };
  }
  if (event && event.status !== "cancelled") {
    const draft = draftFromEvent({ ...source, event }, timeZone);
    return { draft, isLate: false, problem: null };
  }
  const refused = isLockedOut(error) ? errorMessage(error) : null;
  return {
    draft: null,
    isLate: isFetched,
    problem: event ? "This event no longer exists." : refused,
  };
}

export default function EventScreen() {
  const latest = useAtomValue(eventEditorDraftAtom);
  const params = useLocalSearchParams<{ title?: string; without?: string }>();
  // Built ahead of its press, the page shows whichever event is pressed.
  // Once open it keeps its event: a press on another sets that one's draft
  // before its page takes this one's place, which "Discard changes?" may
  // stop. Its own event's changes (an invitation answered) still come.
  const [own, setOwn] = useKeptState<EventDraft | null>("event", null);
  const [source, setSource] = useStoredState<EventSource | null>(
    "source",
    null
  );
  const again = useDraftAgain(own ? null : source);
  const first = source ? again.draft : latest;
  const draft = isSameEvent(latest, own) ? latest : (own ?? first);
  const isOpen = !useRoute().isPreloaded;
  if (isOpen && draft && draft !== own) {
    setOwn(draft);
    setSource(
      draft.mode === "create"
        ? draft
        : { ...draft.sourceCalendar, eventId: draft.eventId, mode: "edit" }
    );
  }
  if (!draft) {
    return source ? (
      <NoEditor isLate={again.isLate} problem={again.problem} />
    ) : (
      <Redirect href="/calendar" />
    );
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
