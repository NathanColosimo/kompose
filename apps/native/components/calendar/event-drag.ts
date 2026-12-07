import type { RecurrenceScope } from "@kompose/google-cal/schema";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { isRecurringGoogleEvent } from "@kompose/state/google-event-recurrence";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import { useAtomValue } from "jotai";
import { useCallback } from "react";
import { askEventSaveScope } from "@/lib/scope-alert";
import type { BlockChange } from "./block-drag";
import type {
  AllDayGoogleEvent,
  GoogleEventSource,
  PositionedGoogleEvent,
} from "./day-items";
import { eventDropTimes } from "./drop-saves";

/**
 * Saves a timed event where a drag on the grid dropped it, or with the
 * start or end a handle was dragged to, and an all-day event on the days
 * its bar was dragged to. A timed event carried into the all-day row
 * becomes all-day, and an all-day one carried into the hours an hour long,
 * as the event editor's "All day" switch makes them. One event changes on
 * screen at once and goes back if the save fails. A repeating event first asks which events
 * change, with the question the event editor asks for a new time (see
 * documents/mobile-event-editor.md); its series loads while it is `held`,
 * since the question needs it.
 */
export function useEventDrag(held: GoogleEventSource | null) {
  const timeZone = useAtomValue(timezoneAtom);
  const {
    updateEvent: { mutate },
  } = useGoogleEventMutations();
  const { retry, ruleFailed, ruleReady } = useRecurringEventMaster({
    accountId: held?.accountId ?? "",
    calendarId: held?.calendarId ?? "",
    event: held?.event ?? null,
  });

  return useCallback(
    (
      item: AllDayGoogleEvent | PositionedGoogleEvent,
      by: BlockChange,
      /** Draws the block as it was again, for a change that isn't saved. */
      putBack: () => void
    ) => {
      const { accountId, calendarId, event } = item.source;
      const { dateMoved, ...times } = eventDropTimes(event, item, by, timeZone);
      const save = (scope: RecurrenceScope) =>
        mutate(
          {
            accountId,
            calendarId,
            // A series takes only the new times, so this occurrence's own
            // title and details don't spread to it.
            event:
              scope === "this"
                ? { ...event, ...times }
                : { id: event.id, ...times },
            eventId: event.id,
            failureMessage:
              by.lengthen === 0
                ? "Couldn't move the event."
                : "Couldn't change the event's length.",
            recurrenceScope: scope,
          },
          { onError: putBack }
        );
      if (!(isRecurringGoogleEvent({ event }) || event.originalStartTime)) {
        save("this");
        return;
      }
      // The answer may be Cancel, and a change to the series shows only
      // once it has saved: the block waits as it was.
      putBack();

      askEventSaveScope(
        {
          calendarMoved: false,
          dateMoved,
          patternChanged: false,
          seriesRuleFailed: ruleFailed,
          seriesRuleLoaded: Boolean(event.recurrence?.length || ruleReady),
        },
        save,
        retry
      );
    },
    [mutate, retry, ruleFailed, ruleReady, timeZone]
  );
}
