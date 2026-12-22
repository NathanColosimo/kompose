import type { Event } from "@kompose/google-cal/schema";
import { getGoogleEventEditBlockReason } from "@kompose/google-cal/schema";

/** Starts the id of an event that Google hasn't answered for yet. */
export const OPTIMISTIC_EVENT_ID = "optimistic-";

const READ_ONLY_ROLES = new Set(["freeBusyReader", "reader"]);

export function canWriteCalendar(
  accessRole: string | null | undefined
): boolean {
  return !(accessRole && READ_ONLY_ROLES.has(accessRole));
}

/** The UI also respects the calendar's access role when it is loaded. */
export function calendarEventEditBlockReason(
  event: Event,
  accessRole?: string | null
): string | null {
  if (!canWriteCalendar(accessRole)) {
    return "You can only view this calendar, so its events can't be edited here.";
  }
  return getGoogleEventEditBlockReason(event);
}
