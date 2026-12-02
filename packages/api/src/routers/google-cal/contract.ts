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

// --- Calendars ---
export const ListCalendarsInputSchema = z.object({
  accountId: z.string(),
});

export const listCalendars = oc
  .input(ListCalendarsInputSchema)
  .output(z.array(CalendarSchema));

export const GetCalendarInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
});
export const getCalendar = oc
  .input(GetCalendarInputSchema)
  .output(CalendarSchema);

export const CreateCalendarInputSchemaFull = z.object({
  accountId: z.string(),
  calendar: CreateCalendarInputSchema,
});
export const createCalendar = oc
  .input(CreateCalendarInputSchemaFull)
  .output(CalendarSchema);

export const UpdateCalendarInputSchema = z.object({
  accountId: z.string(),
  calendar: CreateCalendarInputSchema,
  calendarId: z.string(),
});

export const updateCalendar = oc
  .input(UpdateCalendarInputSchema)
  .output(CalendarSchema);

export const DeleteCalendarInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
});

export const deleteCalendar = oc
  .input(DeleteCalendarInputSchema)
  .output(z.null());

// --- Events ---

const CalendarEventsSchema = z.discriminatedUnion("status", [
  z.object({ events: z.array(EventSchema), status: z.literal("loaded") }),
  z.object({
    /** What this calendar's own request would have failed with. */
    error: z.object({ code: z.string(), message: z.string() }),
    status: z.literal("failed"),
  }),
]);

export const ListEventsInputSchema = z.object({
  calendars: z
    .array(z.object({ accountId: z.string(), calendarId: z.string() }))
    .min(1),
  timeMax: z.iso
    .datetime({ offset: true })
    .describe("End of time window (ISO datetime with offset)."),
  timeMin: z.iso
    .datetime({ offset: true })
    .describe("Start of time window (ISO datetime with offset)."),
});

/** One result per requested calendar, in the order requested. */
export const listEvents = oc
  .input(ListEventsInputSchema)
  .output(z.array(CalendarEventsSchema));

export const GetEventInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  eventId: z.string(),
});

export const getEvent = oc.input(GetEventInputSchema).output(EventSchema);

export const CreateEventInputSchemaFull = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  event: CreateEventInputSchema,
});

export const createEvent = oc
  .input(CreateEventInputSchemaFull)
  .output(EventSchema);

export const UpdateEventInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  event: CreateEventInputSchema,
  eventId: z.string(),
  scope: RecurrenceScopeSchema,
});

export const updateEvent = oc.input(UpdateEventInputSchema).output(EventSchema);

export const MoveEventInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  destinationCalendarId: z.string(),
  eventId: z.string(),
  scope: RecurrenceScopeSchema,
});

export const moveEvent = oc.input(MoveEventInputSchema).output(EventSchema);

export const DeleteEventInputSchema = z.object({
  accountId: z.string(),
  calendarId: z.string(),
  eventId: z.string(),
  scope: RecurrenceScopeSchema,
});
export type CreateEventInput = z.infer<typeof CreateEventInputSchemaFull>;
export type MoveEventInput = z.infer<typeof MoveEventInputSchema>;
export type DeleteEventInput = z.infer<typeof DeleteEventInputSchema>;

export const deleteEvent = oc.input(DeleteEventInputSchema).output(z.null());

// --- Colors ---

export const listColors = oc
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
    update: updateEvent,
  },
};
