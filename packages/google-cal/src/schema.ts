import { z } from "zod";

const googleEventOpaqueObjectSchema = z.record(z.string(), z.unknown());
const gmailGeneratedEventDescriptionMarker =
  "This event was created from an email you received in Gmail.";

const reminderSchema = z.object({ method: z.string(), minutes: z.number() });

export const CalendarSchema = z.object({
  id: z.string(),
  summary: z.string(),
  description: z.string().optional(),
  timeZone: z.string().optional(),
  primary: z.boolean().optional(),
  accessRole: z.string().optional(),
  backgroundColor: z.string().optional(),
  foregroundColor: z.string().optional(),
  colorId: z.string().optional(),
  selected: z.boolean().optional(),
  hidden: z.boolean().optional(),
  summaryOverride: z.string().optional(),
  defaultReminders: z.array(reminderSchema).optional(),
});

export type Calendar = z.infer<typeof CalendarSchema>;

export const CreateCalendarInputSchema = CalendarSchema.omit({
  id: true,
  primary: true,
  accessRole: true,
});

export type CreateCalendar = z.infer<typeof CreateCalendarInputSchema>;

const eventTimeSchema = z.object({
  dateTime: z.string().optional(),
  date: z.string().optional(),
  timeZone: z.string().optional(),
});

const conferenceSolutionKeySchema = z
  .object({ type: z.string().optional() })
  .optional();

export const EventSchema = z.object({
  id: z.string(),
  summary: z.string().optional(),
  description: z.string().optional(),
  location: z.string().optional(),
  status: z.string().optional(),
  htmlLink: z.string().optional(),
  colorId: z.string().optional(),
  eventType: z.string().optional(),
  locked: z.boolean().optional(),
  birthdayProperties: googleEventOpaqueObjectSchema.optional(),
  extendedProperties: googleEventOpaqueObjectSchema.optional(),
  focusTimeProperties: googleEventOpaqueObjectSchema.optional(),

  // Present on recurring instances; identifies the original start of the series occurrence.
  originalStartTime: eventTimeSchema.optional(),
  start: eventTimeSchema,
  end: eventTimeSchema,

  recurrence: z.array(z.string()).optional(),
  recurringEventId: z.string().optional(),

  organizer: z
    .object({
      id: z.string().optional(),
      email: z.string().optional(),
      displayName: z.string().optional(),
      self: z.boolean().optional(),
    })
    .optional(),

  attendees: z
    .array(
      z.object({
        id: z.string().optional(),
        email: z.string().optional(),
        displayName: z.string().optional(),
        organizer: z.boolean().optional(),
        self: z.boolean().optional(),
        resource: z.boolean().optional(),
        optional: z.boolean().optional(),
        additionalGuests: z.number().optional(),
        responseStatus: z.string().optional(),
        comment: z.string().optional(),
      })
    )
    .optional(),

  outOfOfficeProperties: googleEventOpaqueObjectSchema.optional(),
  workingLocationProperties: googleEventOpaqueObjectSchema.optional(),

  // Settings Kompose doesn't show, read so a save can send them back.
  transparency: z.string().optional(),
  visibility: z.string().optional(),
  guestsCanInviteOthers: z.boolean().optional(),
  guestsCanModify: z.boolean().optional(),
  guestsCanSeeOtherGuests: z.boolean().optional(),
  reminders: z
    .object({
      useDefault: z.boolean().optional(),
      overrides: z.array(reminderSchema).optional(),
    })
    .optional(),

  conferenceData: z
    .object({
      entryPoints: z
        .array(
          z.object({
            entryPointType: z.string().optional(),
            uri: z.url().optional(),
            label: z.string().optional(),
            pin: z.string().optional(),
            accessCode: z.string().optional(),
            meetingCode: z.string().optional(),
            passcode: z.string().optional(),
            password: z.string().optional(),
          })
        )
        .optional(),
      conferenceSolution: z
        .object({
          key: conferenceSolutionKeySchema,
          name: z.string().optional(),
          iconUri: z.string().optional(),
        })
        .optional(),
      createRequest: z
        .object({
          requestId: z.string().optional(),
          conferenceSolutionKey: conferenceSolutionKeySchema,
        })
        .optional(),
      conferenceId: z.string().optional(),
    })
    .optional(),
});

export type Event = z.infer<typeof EventSchema>;

/**
 * An event as a sync reads it. Google may send nothing of a cancelled one but
 * its ID and, for a day of a series, which day that is.
 */
export const EventChangeSchema = z.discriminatedUnion("status", [
  EventSchema.extend({
    etag: z.string(),
    status: z.enum(["confirmed", "tentative"]),
  }),
  EventSchema.pick({
    id: true,
    originalStartTime: true,
    recurringEventId: true,
  }).extend({ status: z.literal("cancelled") }),
]);

export type EventChange = z.infer<typeof EventChangeSchema>;

type GoogleEventEditabilityInput = Pick<
  Event,
  "description" | "eventType" | "locked"
>;

export function isGoogleEventFromGmail(
  event: Pick<Event, "description" | "eventType">
): boolean {
  return (
    event.eventType === "fromGmail" ||
    event.description?.includes(gmailGeneratedEventDescriptionMarker) === true
  );
}

export function getGoogleEventEditBlockReason(
  event: GoogleEventEditabilityInput
): string | null {
  if (event.locked) {
    return "Google marked this event as locked, so it can't be edited here.";
  }

  if (isGoogleEventFromGmail(event)) {
    return "Events automatically created from Gmail can't be rescheduled here.";
  }

  if (event.eventType === "birthday") {
    return "Birthday events are managed by Google and can't be edited here.";
  }

  return null;
}

export const RecurrenceScopeSchema = z.enum(["this", "all", "following"]);
export type RecurrenceScope = z.infer<typeof RecurrenceScopeSchema>;

export const CreateEventInputSchema = EventSchema.omit({
  id: true,
  htmlLink: true,
  organizer: true,
});

export type CreateEvent = z.infer<typeof CreateEventInputSchema>;

const paletteSchema = z
  .record(
    z.string(),
    z.object({
      background: z.string().optional(),
      foreground: z.string().optional(),
    })
  )
  .optional();

export const ColorsSchema = z.object({
  kind: z.string().optional(),
  updated: z.string().optional(),
  calendar: paletteSchema,
  event: paletteSchema,
});

export type Colors = z.infer<typeof ColorsSchema>;
