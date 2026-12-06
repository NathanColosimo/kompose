import type {
  Calendar,
  Event as GoogleEvent,
} from "@kompose/google-cal/schema";
import { Temporal } from "temporal-polyfill";
import { formatPlainTime } from "@/lib/time-format";

/**
 * An event's alerts are Google's: its own `popup` reminders, or its
 * calendar's defaults. Kompose keeps none of its own, so the phone, the web
 * and Google Calendar agree. See documents/mobile.md, "Reminders".
 */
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
 * How many minutes before its start an event alerts, once for each alert.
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

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

const MINUTES_PER_DAY = 24 * 60;

/**
 * An alert in words. A timed event's is so long before its start ("10
 * minutes before"). An all-day event starts at midnight, so its alert is a
 * time of day on an earlier day ("1 day before at 9:00 AM").
 */
export function alertLabel(minutes: number, allDay: boolean): string {
  if (allDay) {
    const daysBefore = Math.ceil(minutes / MINUTES_PER_DAY);
    const time = formatPlainTime(
      new Temporal.PlainTime().add({
        minutes: daysBefore * MINUTES_PER_DAY - minutes,
      })
    );
    return daysBefore > 0
      ? `${plural(daysBefore, "day")} before at ${time}`
      : `On the day at ${time}`;
  }
  if (minutes === 0) {
    return "At time of event";
  }
  if (minutes % MINUTES_PER_DAY === 0) {
    return `${plural(minutes / MINUTES_PER_DAY, "day")} before`;
  }
  if (minutes % 60 === 0) {
    return `${plural(minutes / 60, "hour")} before`;
  }
  return `${plural(minutes, "minute")} before`;
}

/** What the Alert row can be set to, as minutes before the start. */
const TIMED_CHOICES = [0, 5, 10, 15, 30, 60, MINUTES_PER_DAY];
/** 9:00 AM one day, two days and a week before, as Google Calendar offers. */
const ALL_DAY_CHOICES = [1, 2, 7].map((days) => days * MINUTES_PER_DAY - 540);

/**
 * The Alert row's value: the calendar's default, no alert, one alert so
 * many minutes before, or several alerts set in Google Calendar, which the
 * row shows and keeps until another choice replaces them.
 */
export type AlertChoice = "default" | "none" | "several" | `${number}`;

export function alertChoice(
  reminders: EventReminders | undefined
): AlertChoice {
  if (!reminders || reminders.useDefault) {
    return "default";
  }
  const minutes = popupMinutes(reminders.overrides);
  if (minutes.length > 1) {
    return "several";
  }
  return minutes[0] === undefined ? "none" : `${minutes[0]}`;
}

/**
 * The reminders to save for a choice from the menu. The event's email
 * reminders, which the row doesn't show, stay as they are.
 */
export function remindersFor(
  choice: Exclude<AlertChoice, "several">,
  current: EventReminders | undefined
): EventReminders {
  if (choice === "default") {
    return { useDefault: true };
  }
  const kept = current?.useDefault
    ? []
    : (current?.overrides ?? []).filter(({ method }) => method !== "popup");
  return {
    overrides:
      choice === "none"
        ? kept
        : [...kept, { method: "popup", minutes: Number(choice) }],
    useDefault: false,
  };
}

/** "10 minutes before", "None", or "2 alerts": what a set of alerts is. */
function alertsLabel(minutes: number[], allDay: boolean): string {
  if (minutes.length > 1) {
    return `${minutes.length} alerts`;
  }
  return minutes[0] === undefined ? "None" : alertLabel(minutes[0], allDay);
}

/**
 * The Alert menu for an event: the calendar's default with what it is, then
 * None and the usual times, with the event's own alert added when it is
 * none of those. `chip` is the chosen one, as short as the row's chip needs.
 */
export function alertMenu({
  allDay,
  calendar,
  reminders,
}: {
  allDay: boolean;
  calendar: Pick<Calendar, "defaultReminders"> | undefined;
  reminders: EventReminders | undefined;
}): { chip: string; options: { label: string; value: AlertChoice }[] } {
  const own = reminders?.useDefault ? [] : popupMinutes(reminders?.overrides);
  const usual = allDay ? ALL_DAY_CHOICES : TIMED_CHOICES;
  const minutes =
    own.length === 1 && own[0] !== undefined && !usual.includes(own[0])
      ? [...usual, own[0]].sort((a, b) => a - b)
      : usual;
  // The API doesn't say what an all-day event's default is.
  const defaults = allDay
    ? null
    : alertsLabel(
        popupMinutes(calendar?.defaultReminders),
        false
      ).toLowerCase();
  const options: { label: string; value: AlertChoice }[] = [
    {
      label: defaults ? `Calendar default (${defaults})` : "Calendar default",
      value: "default",
    },
    { label: "None", value: "none" },
    ...minutes.map((each) => ({
      label: alertLabel(each, allDay),
      value: `${each}` as const,
    })),
  ];
  if (own.length > 1) {
    options.push({ label: alertsLabel(own, allDay), value: "several" });
  }
  const choice = alertChoice(reminders);
  const chosen = options.find((option) => option.value === choice);
  return {
    chip:
      choice === "default" && defaults
        ? `Default (${defaults})`
        : (chosen?.label ?? "None"),
    options,
  };
}
