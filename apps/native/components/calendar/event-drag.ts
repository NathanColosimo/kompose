import type { RecurrenceScope } from "@kompose/google-cal/schema";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import type {
  AllDayGoogleEvent,
  GoogleEventSource,
  PositionedGoogleEvent,
} from "@kompose/state/day-items";
import {
  isRecurringGoogleEvent,
  seriesOnMove,
} from "@kompose/state/google-event-recurrence";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import { useAtomValue } from "jotai";
import { useCallback } from "react";
import { askEventSaveScope } from "@/lib/scope-alert";
import type { BlockChange } from "./block-drag";
import { eventDropTimes } from "./drop-saves";

/** A repeating event's series loads while it is `held`: the question its drop asks needs it. */
export function useEventDrag(held: GoogleEventSource | null) {
  const timeZone = useAtomValue(timezoneAtom);
  const {
    updateEvent: { mutate },
  } = useGoogleEventMutations();
  const { data, laterDaysReset, retry, ruleFailed, ruleReady } =
    useRecurringEventMaster({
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
            changes: times,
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
          laterDaysReset: laterDaysReset(),
          patternChanged: false,
          ...(dateMoved && seriesOnMove(data ?? event, event, times, timeZone)),
          seriesRuleFailed: ruleFailed,
          seriesRuleLoaded: Boolean(event.recurrence?.length || ruleReady),
        },
        save,
        retry
      );
    },
    [data, laterDaysReset, mutate, retry, ruleFailed, ruleReady, timeZone]
  );
}
