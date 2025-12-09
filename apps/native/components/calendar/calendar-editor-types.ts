import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import type { CalendarIdentifier } from "@kompose/state/atoms/visible-calendars";
import type { EventGuest } from "@kompose/state/google-event-guests";
import type { Temporal } from "temporal-polyfill";

export type CalendarOption = CalendarIdentifier & {
  label: string;
  color?: string | null;
  /** Google's access role: only owners and writers can change events. */
  accessRole?: string | null;
};

interface EventDraftBase {
  allDay: boolean;
  /** Everyone invited, rooms included, as Google lists them. */
  attendees: EventGuest[];
  calendar: CalendarIdentifier;
  colorId?: string | null;
  conferenceData?: GoogleEvent["conferenceData"] | null;
  description: string;
  endDate: Temporal.PlainDate;
  endTime: Temporal.PlainTime | null;
  location: string;
  recurrence: string[];
  /**
   * The user used the Repeat control. Only then is the repeat saved, since
   * an occurrence's pattern may load after the editor opened.
   */
  recurrenceEdited?: boolean;
  /** The event's alerts, as Google keeps them; unset is the calendar's default. */
  reminders?: GoogleEvent["reminders"];
  startDate: Temporal.PlainDate;
  startTime: Temporal.PlainTime | null;
  summary: string;
}

export interface CreateEventDraft extends EventDraftBase {
  mode: "create";
}

export interface EditEventDraft extends EventDraftBase {
  eventId: string;
  mode: "edit";
  sourceCalendar: CalendarIdentifier;
  sourceEvent: GoogleEvent;
}

export type EventDraft = CreateEventDraft | EditEventDraft;

export type EventPicker =
  | "color"
  | "count"
  | "endDate"
  | "endTime"
  | "startDate"
  | "startTime"
  | "until";
