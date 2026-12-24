import type { QueryClient } from "@tanstack/react-query";
import type { CalendarIdentifier } from "./atoms/visible-calendars";

/** The mutation key of a change to an event that shows before it's saved. */
export const GOOGLE_EVENT_WRITE_KEY = ["google-event-write"] as const;

/** Whether a change to one of the calendar's events is being saved. */
export function isSavingGoogleEvents(
  queryClient: QueryClient,
  { accountId, calendarId }: CalendarIdentifier
) {
  return (
    queryClient.isMutating({
      mutationKey: GOOGLE_EVENT_WRITE_KEY,
      predicate: ({ state }) => {
        const write = state.variables as CalendarIdentifier;
        return write.accountId === accountId && write.calendarId === calendarId;
      },
    }) > 0
  );
}
