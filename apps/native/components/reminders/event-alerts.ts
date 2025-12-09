import type {
  Calendar,
  Event as GoogleEvent,
} from "@kompose/google-cal/schema";

type EventReminders = NonNullable<GoogleEvent["reminders"]>;

type Reminder = NonNullable<EventReminders["overrides"]>[number];

/** The minutes of the reminders that show on screen, soonest alert last. */
function popupMinutes(reminders: Reminder[] | undefined): number[] {
  const minutes = (reminders ?? []).flatMap((reminder) =>
    reminder.method === "popup" && reminder.minutes !== undefined
      ? [reminder.minutes]
      : []
  );
  return [...new Set(minutes)].sort((a, b) => b - a);
}

/**
 * A calendar's defaults are for timed events: Google keeps an all-day
 * event's defaults to itself, so one alerts only with reminders of its own.
 */
export function eventAlertMinutes(
  event: Pick<GoogleEvent, "reminders" | "start">,
  calendar: Pick<Calendar, "defaultReminders"> | undefined
): number[] {
  if (!event.reminders) {
    return [];
  }
  if (!event.reminders.useDefault) {
    return popupMinutes(event.reminders.overrides);
  }
  return event.start.date ? [] : popupMinutes(calendar?.defaultReminders);
}
