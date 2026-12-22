import { useSetAtom } from "jotai";
import { usePathname, useRouter } from "next/navigation";
import { useCallback } from "react";
import {
  calendarViewAtom,
  createEventRequestedAtom,
} from "@/state/calendar-navigation";
import { sidebarLeftNarrowOpenAtom } from "@/state/sidebar";

const CALENDAR_PATH = "/dashboard";

/**
 * Open the new-event editor. The hours grid handles the request, so from
 * another page (Settings) this goes back to the calendar first, and from
 * the agenda to the days it left.
 */
export function useRequestCreateEvent() {
  const router = useRouter();
  const pathname = usePathname();
  const requestCreateEvent = useSetAtom(createEventRequestedAtom);
  const setCalendarView = useSetAtom(calendarViewAtom);
  const setTaskListOpen = useSetAtom(sidebarLeftNarrowOpenAtom);
  return useCallback(() => {
    setCalendarView("days");
    setTaskListOpen(false);
    requestCreateEvent(Date.now());
    if (pathname !== CALENDAR_PATH) {
      router.push(CALENDAR_PATH);
    }
  }, [pathname, requestCreateEvent, router, setCalendarView, setTaskListOpen]);
}
