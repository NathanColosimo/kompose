import {
  currentDateAtom,
  timezoneAtom,
} from "@kompose/state/atoms/current-date";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useEffectEvent, useLayoutEffect } from "react";
import { Temporal } from "temporal-polyfill";
import {
  CREATE_EVENT_REQUEST_TTL_MS,
  createEventRequestedAtom,
} from "@/state/calendar-navigation";
import { keyboardCreateStart } from "../keyboard-create-start";
import {
  DEFAULT_EVENT_DURATION_MINUTES,
  useEventCreation,
} from "./use-event-creation";

/**
 * Keyboard and command-bar path to a new event, on one of `days`: the grid's
 * slots are mouse-only. `onOpen` runs as its editor opens.
 */
export function useCreateEventRequest(
  days: Temporal.PlainDate[],
  onOpen: (start: Temporal.ZonedDateTime) => void
) {
  const { actions } = useEventCreation();
  const timeZone = useAtomValue(timezoneAtom);
  const [requestedAt, setRequestedAt] = useAtom(createEventRequestedAtom);
  const setCurrentDate = useSetAtom(currentDateAtom);
  const opened = useEffectEvent(onOpen);
  useLayoutEffect(() => {
    if (requestedAt === null) {
      return;
    }
    // One left waiting (calendars never loaded) can't open an editor on
    // some later visit.
    if (Date.now() - requestedAt > CREATE_EVENT_REQUEST_TTL_MS) {
      setRequestedAt(null);
      return;
    }
    const start = keyboardCreateStart({
      length: Temporal.Duration.from({
        minutes: DEFAULT_EVENT_DURATION_MINUTES,
      }),
      now: Temporal.Now.zonedDateTimeISO(timeZone),
      visibleDays: days,
    });
    const startDay = start.toPlainDate();
    if (!days.some((day) => day.equals(startDay))) {
      // Show that day first; the request stays and runs once it's visible.
      setCurrentDate(startDay);
      return;
    }
    const result = actions.createAt(start);
    if (result === "waiting") {
      // Opened from another page: the calendars are still loading. The
      // request stays and runs again once they have.
      return;
    }
    setRequestedAt(null);
    opened(start);
  }, [actions, days, requestedAt, setCurrentDate, setRequestedAt, timeZone]);
}
