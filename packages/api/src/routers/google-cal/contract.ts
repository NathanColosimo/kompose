import {
  CalendarSchema,
  ColorsSchema,
  CreateCalendarInputSchema,
  CreateEventInputSchema,
  EventSchema,
  RecurrenceScopeSchema,
} from "@kompose/google-cal/schema";
import { oc } from "@orpc/contract";
import { z } from "zod";

/** Shared errors for linked account lookups and calls to Google. */
export const googleErrors = {
  BAD_GATEWAY: { message: "Google Calendar request failed. Try again." },
  PRECONDITION_FAILED: {},
};
const google = oc.errors(googleErrors);

/** A change to one event, which some event types don't allow. */
export const googleEventEditErrors = { ...googleErrors, BAD_REQUEST: {} };
const googleEventEdit = oc.errors(googleEventEditErrors);

const accountKey = z.object({ accountId: z.string() });
const calendarKey = accountKey.extend({ calendarId: z.string() });
const eventKey = calendarKey.extend({ eventId: z.string() });
const scopedEvent = eventKey.extend({ scope: RecurrenceScopeSchema });

// --- Calendars ---
export const ListCalendarsInputSchema = accountKey;

export const listCalendars = google
  .input(ListCalendarsInputSchema)
  .output(z.array(CalendarSchema));

export const GetCalendarInputSchema = calendarKey;
export const getCalendar = google
  .input(GetCalendarInputSchema)
  .output(CalendarSchema);

export const CreateCalendarInputSchemaFull = accountKey.extend({
  calendar: CreateCalendarInputSchema,
});
export const createCalendar = google
  .input(CreateCalendarInputSchemaFull)
  .output(CalendarSchema);

export const UpdateCalendarInputSchema = calendarKey.extend({
  calendar: CreateCalendarInputSchema,
});

export const updateCalendar = google
  .input(UpdateCalendarInputSchema)
  .output(CalendarSchema);

export const DeleteCalendarInputSchema = calendarKey;

export const deleteCalendar = google
  .input(DeleteCalendarInputSchema)
  .output(z.null());

// --- Events ---

export const listEventsParamsSchema = z.object({
  query: z
    .string()
    .trim()
    .describe("Words that must all be in the title, description or location.")
    .nullable()
    .optional(),
  timeMax: z.iso
    .datetime({ offset: true })
    .describe("End of time window (ISO datetime with offset)."),
  timeMin: z.iso
    .datetime({ offset: true })
    .describe("Start of time window (ISO datetime with offset)."),
});

export const ListEventsInputSchema = calendarKey.extend({
  params: listEventsParamsSchema,
});

export const listEvents = google
  .input(ListEventsInputSchema)
  .output(z.array(EventSchema));

export const GetEventInputSchema = eventKey;

export const getEvent = google.input(GetEventInputSchema).output(EventSchema);

export const CreateEventInputSchemaFull = calendarKey.extend({
  event: CreateEventInputSchema,
});

export const createEvent = google
  .input(CreateEventInputSchemaFull)
  .output(EventSchema);

export const UpdateEventInputSchema = scopedEvent.extend({
  event: CreateEventInputSchema,
});

export const updateEvent = googleEventEdit
  .input(UpdateEventInputSchema)
  .output(EventSchema);

export const MoveEventInputSchema = scopedEvent.extend({
  destinationCalendarId: z.string(),
});

export const moveEvent = googleEventEdit
  .input(MoveEventInputSchema)
  .output(EventSchema);

export const DeleteEventInputSchema = scopedEvent;
export type CreateEventInput = z.infer<typeof CreateEventInputSchemaFull>;
export type MoveEventInput = z.infer<typeof MoveEventInputSchema>;
export type DeleteEventInput = z.infer<typeof DeleteEventInputSchema>;

export const deleteEvent = googleEventEdit
  .input(DeleteEventInputSchema)
  .output(z.null());

// --- Colors ---

export const listColors = google.input(accountKey).output(ColorsSchema);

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
    update: updateEvent,
  },
};
