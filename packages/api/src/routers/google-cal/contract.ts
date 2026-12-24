import { EVENT_ANSWERS } from "@kompose/google-cal/event-guests";
import {
  CalendarSchema,
  ColorsSchema,
  CreateCalendarInputSchema,
  CreateEventInputSchema,
  EventSchema,
  GuestChangesSchema,
  RecurrenceScopeSchema,
  SendUpdatesSchema,
} from "@kompose/google-cal/schema";
import { oc } from "@orpc/contract";
import { z } from "zod";

/** Every procedure calls Google with the user's linked account. */
export const googleErrors = {
  BAD_GATEWAY: { message: "Google Calendar request failed. Try again." },
  PRECONDITION_FAILED: {},
};
const google = oc.errors(googleErrors);

/** A change to one event, which some event types don't allow. */
export const googleEventEditErrors = { ...googleErrors, BAD_REQUEST: {} };
const googleEventEdit = oc.errors(googleEventEditErrors);

// --- Calendars ---
export const ListCalendarsInputSchema = z.object({
  accountId: z.string(),
});

export const listCalendars = google
  .input(ListCalendarsInputSchema)
  .output(z.array(CalendarSchema));

export const GetCalendarInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
});
export const getCalendar = google
  .input(GetCalendarInputSchema)
  .output(CalendarSchema);

export const CreateCalendarInputSchemaFull = z.object({
  accountId: z.string(),
  calendar: CreateCalendarInputSchema,
});
export const createCalendar = google
  .input(CreateCalendarInputSchemaFull)
  .output(CalendarSchema);

export const UpdateCalendarInputSchema = z.object({
  accountId: z.string(),
  calendar: CreateCalendarInputSchema,
  calendarId: z.string(),
});

export const updateCalendar = google
  .input(UpdateCalendarInputSchema)
  .output(CalendarSchema);

export const DeleteCalendarInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
});

export const deleteCalendar = google
  .input(DeleteCalendarInputSchema)
  .output(z.null());

// --- Events ---

export const listEventsParamsSchema = z.object({
  query: z
    .string()
    .trim()
    .describe("Text filter for title, description, or location.")
    .nullable()
    .optional(),
  timeMax: z.iso
    .datetime({ offset: true })
    .describe("End of time window (ISO datetime with offset)."),
  timeMin: z.iso
    .datetime({ offset: true })
    .describe("Start of time window (ISO datetime with offset)."),
});

export const ListEventsInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  params: listEventsParamsSchema,
});

export const listEvents = google
  .input(ListEventsInputSchema)
  .output(z.array(EventSchema));

export const GetEventInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  eventId: z.string(),
});

export const getEvent = google.input(GetEventInputSchema).output(EventSchema);

export const CreateEventInputSchemaFull = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  event: CreateEventInputSchema,
  sendUpdates: SendUpdatesSchema.optional(),
});

export const createEvent = google
  .input(CreateEventInputSchemaFull)
  .output(EventSchema);

export const UpdateEventInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  event: CreateEventInputSchema,
  eventId: z.string(),
  /** Applied to the guests Google has, so an old list here can't drop one. */
  guests: GuestChangesSchema.optional(),
  scope: RecurrenceScopeSchema,
});

export const updateEvent = googleEventEdit
  .input(UpdateEventInputSchema)
  .output(EventSchema);

export const MoveEventInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  destinationCalendarId: z.string(),
  eventId: z.string(),
  scope: RecurrenceScopeSchema,
  /** Google emails the guests about the new calendar unless told not to. */
  sendUpdates: SendUpdatesSchema.optional(),
});

export const moveEvent = googleEventEdit
  .input(MoveEventInputSchema)
  .output(EventSchema);

export const DeleteEventInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  eventId: z.string(),
  scope: RecurrenceScopeSchema,
  /** The user's answer; left out when there was nobody to ask about. */
  sendUpdates: SendUpdatesSchema.optional(),
});
export type CreateEventInput = z.infer<typeof CreateEventInputSchemaFull>;
export type MoveEventInput = z.infer<typeof MoveEventInputSchema>;
export type DeleteEventInput = z.infer<typeof DeleteEventInputSchema>;

export const deleteEvent = googleEventEdit
  .input(DeleteEventInputSchema)
  .output(z.null());

export const RespondToEventInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  eventId: z.string(),
  response: z.enum(EVENT_ANSWERS),
  scope: RecurrenceScopeSchema.extract(["this", "all"]),
});

export type RespondToEventInput = z.infer<typeof RespondToEventInputSchema>;

/** Changes the account's own answer to an invitation, and nothing else. */
export const respondToEvent = google
  .input(RespondToEventInputSchema)
  .output(EventSchema);

// --- Colors ---

export const listColors = google
  .input(z.object({ accountId: z.string() }))
  .output(ColorsSchema);

export const googleCalContract = {
  calendars: {
    create: createCalendar,
    delete: deleteCalendar,
    get: getCalendar,
    list: listCalendars,
    update: updateCalendar,
  },
  colors: {
    list: listColors,
  },
  events: {
    create: createEvent,
    delete: deleteEvent,
    get: getEvent,
    list: listEvents,
    move: moveEvent,
    respond: respondToEvent,
    update: updateEvent,
  },
};
