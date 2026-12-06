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
import { Temporal } from "temporal-polyfill";
import { askEventSaveScope } from "@/lib/scope-alert";
import type { BlockChange } from "./block-drag";
import { changedTimes } from "./block-drag";
import type {
  AllDayGoogleEvent,
  GoogleEventSource,
  PositionedGoogleEvent,
} from "./day-items";

/** A dragged event's new start and end, as Google takes them. */
function draggedTimes(
  item: AllDayGoogleEvent | PositionedGoogleEvent,
  by: BlockChange,
  timeZone: string
) {
  const { event } = item.source;
  if (!("start" in item)) {
    // An all-day event moves by whole days and keeps how many it covers.
    const moved = (date: string | undefined) => ({
      date: Temporal.PlainDate.from(date ?? item.date)
        .add({ days: by.days })
        .toString(),
    });
    return {
      dateMoved: true,
      end: withEditedTime(event.end, moved(event.end.date)),
      start: withEditedTime(event.start, moved(event.start.date)),
    };
  }
  const dragged = changedTimes(item.start, item.end, by);
  // An event keeps its own zone, which Google repeats a series in.
  const zone = eventTimeZone(event, timeZone);
  const at = (time: Temporal.ZonedDateTime) => ({
    dateTime: time.toInstant().toString(),
    timeZone: zone,
  });
  return {
    dateMoved: !dragged.start.toPlainDate().equals(item.start.toPlainDate()),
    end: withEditedTime(event.end, at(dragged.end)),
    start: withEditedTime(event.start, at(dragged.start)),
  };
}

/**
 * Saves a timed event where a drag on the grid dropped it, or with the
 * start or end a handle was dragged to, and an all-day event on the days
 * its bar was dragged to. One event changes on screen at once and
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
      item: AllDayGoogleEvent | PositionedGoogleEvent,
      by: BlockChange,
      /** Draws the block as it was again, for a change that isn't saved. */
      putBack: () => void
    ) => {
      const { accountId, calendarId, event } = item.source;
      const { dateMoved, ...times } = draggedTimes(item, by, timeZone);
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
