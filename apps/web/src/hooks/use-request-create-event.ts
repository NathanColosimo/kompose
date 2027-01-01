import { useLocation, useNavigate } from "@tanstack/react-router";
import { useSetAtom } from "jotai";
import { useCallback } from "react";
import {
  calendarViewAtom,
  createEventRequestedAtom,
} from "@/state/calendar-navigation";

/**
 * Open the new-event editor. The hours grid handles the request, so from
 * another page (Settings) this goes back to the calendar first, and from
 * the agenda to the days it left.
 */
export function useRequestCreateEvent() {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const requestCreateEvent = useSetAtom(createEventRequestedAtom);
  const setCalendarView = useSetAtom(calendarViewAtom);
  return useCallback(() => {
    setCalendarView("days");
    requestCreateEvent(Date.now());
    if (pathname !== "/dashboard") {
      void navigate({ to: "/dashboard" });
    }
  }, [navigate, pathname, requestCreateEvent, setCalendarView]);
}
