import {
  CalendarSchema,
  ColorsSchema,
  CreateCalendarInputSchema,
  CreateEventInputSchema,
  EventChangesSchema,
  EventSchema,
  NewEventInputSchema,
  RecurrenceScopeSchema,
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
  event: NewEventInputSchema,
});

export const createEvent = google
  .input(CreateEventInputSchemaFull)
  .output(EventSchema);

const EventToUpdateSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  eventId: z.string(),
  scope: RecurrenceScopeSchema,
});

export const UpdateEventInputSchema = z.union([
  EventToUpdateSchema.extend({ changes: EventChangesSchema }),
  // From an app older than `changes`: see `changesFromEvent`.
  EventToUpdateSchema.extend({ event: CreateEventInputSchema }),
]);

export const updateEvent = googleEventEdit
  .input(UpdateEventInputSchema)
  .output(EventSchema);

export const MoveEventInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  destinationCalendarId: z.string(),
  eventId: z.string(),
  scope: RecurrenceScopeSchema,
});

export const moveEvent = googleEventEdit
  .input(MoveEventInputSchema)
  .output(EventSchema);

export const DeleteEventInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  eventId: z.string(),
  scope: RecurrenceScopeSchema,
});
export type CreateEventInput = z.infer<typeof CreateEventInputSchemaFull>;
export type MoveEventInput = z.infer<typeof MoveEventInputSchema>;
export type DeleteEventInput = z.infer<typeof DeleteEventInputSchema>;

export const deleteEvent = googleEventEdit
  .input(DeleteEventInputSchema)
  .output(z.null());

/** A series comes back by its own ID. */
export const RestoreEventInputSchema = DeleteEventInputSchema.omit({
  scope: true,
});
export type RestoreEventInput = z.infer<typeof RestoreEventInputSchema>;

export const restoreEvent = google
  .errors({
    GONE: {
      message: "Google Calendar no longer has it, so it can't be brought back.",
    },
  })
  .input(RestoreEventInputSchema)
  .output(z.null());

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
    restore: restoreEvent,
    update: updateEvent,
  },
};
