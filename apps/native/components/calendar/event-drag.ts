import type { RecurrenceScope } from "@kompose/google-cal/schema";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import {
  eventTimeZone,
  isRecurringGoogleEvent,
} from "@kompose/state/google-event-recurrence";
import { withEditedTime } from "@kompose/state/google-event-times";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import { useAtomValue } from "jotai";
import { useCallback } from "react";
import type { Temporal } from "temporal-polyfill";
import { askEventSaveScope } from "@/lib/scope-alert";
import type { BlockChange } from "./block-drag";
import { changedTimes } from "./block-drag";
import type { GoogleEventSource, PositionedGoogleEvent } from "./day-items";

/**
 * Saves a timed event where a drag on the grid dropped it, or with the
 * start or end a handle was dragged to. One event changes on screen at once and
 * goes back if the save fails. A repeating event first asks which events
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
      { end, source, start }: PositionedGoogleEvent,
      by: BlockChange,
      /** Draws the block as it was again, for a change that isn't saved. */
      putBack: () => void
    ) => {
      const { accountId, calendarId, event } = source;
      const dragged = changedTimes(start, end, by);
      // An event keeps its own zone, which Google repeats a series in.
      const zone = eventTimeZone(event, timeZone);
      const at = (time: Temporal.ZonedDateTime) => ({
        dateTime: time.toInstant().toString(),
        timeZone: zone,
      });
      const times = {
        end: withEditedTime(event.end, at(dragged.end)),
        start: withEditedTime(event.start, at(dragged.start)),
      };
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
          dateMoved: !dragged.start.toPlainDate().equals(start.toPlainDate()),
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
