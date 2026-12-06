import { z } from "zod";

const googleEventOpaqueObjectSchema = z.record(z.string(), z.unknown());
const gmailGeneratedEventDescriptionMarker =
  "This event was created from an email you received in Gmail.";

/** One reminder: a `popup` or `email`, so many minutes before the start. */
const ReminderSchema = z.object({
  method: z.string().optional(),
  minutes: z.number().optional(),
});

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
  // What an event that uses the calendar's default reminders gets.
  defaultReminders: z.array(ReminderSchema).optional(),
});

export type Calendar = z.infer<typeof CalendarSchema>;

export const CreateCalendarInputSchema = CalendarSchema.omit({
  id: true,
  primary: true,
  accessRole: true,
});

export type CreateCalendar = z.infer<typeof CreateCalendarInputSchema>;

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
  originalStartTime: z
    .object({
      dateTime: z.string().optional(),
      date: z.string().optional(),
      timeZone: z.string().optional(),
    })
    .optional(),

  start: z.object({
    dateTime: z.string().optional(),
    date: z.string().optional(),
    timeZone: z.string().optional(),
  }),

  end: z.object({
    dateTime: z.string().optional(),
    date: z.string().optional(),
    timeZone: z.string().optional(),
  }),

  recurrence: z.array(z.string()).optional(),
  recurringEventId: z.string().optional(),

  // The user's own reminders for the event: the calendar's defaults, or
  // these overrides (none listed means no reminder).
  reminders: z
    .object({
      overrides: z.array(ReminderSchema).optional(),
      useDefault: z.boolean().optional(),
    })
    .optional(),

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
        responseStatus: z.string().optional(),
        comment: z.string().optional(),
      })
    )
    .optional(),

  outOfOfficeProperties: googleEventOpaqueObjectSchema.optional(),
  workingLocationProperties: googleEventOpaqueObjectSchema.optional(),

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
          key: z
            .object({
              type: z.string().optional(),
            })
            .optional(),
          name: z.string().optional(),
          iconUri: z.string().optional(),
        })
        .optional(),
      createRequest: z
        .object({
          requestId: z.string().optional(),
          conferenceSolutionKey: z
            .object({
              type: z.string().optional(),
            })
            .optional(),
        })
        .optional(),
      conferenceId: z.string().optional(),
    })
    .optional(),
});

export type Event = z.infer<typeof EventSchema>;

type GoogleEventEditabilityInput = Pick<
  Event,
  "description" | "eventType" | "locked"
>;

function isGoogleEventFromGmail(event: GoogleEventEditabilityInput): boolean {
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

/**
 * Google's `sendUpdates`: which guests are emailed about a change to an
 * event. Left out, Google emails no one.
 */
export const SendUpdatesSchema = z.enum(["all", "externalOnly", "none"]);
export type SendUpdates = z.infer<typeof SendUpdatesSchema>;

/** A guest's answer to an invitation, as Google's `responseStatus` has it. */
export const EventResponseSchema = z.enum([
  "accepted",
  "tentative",
  "declined",
]);
export type EventResponse = z.infer<typeof EventResponseSchema>;

export const CreateEventInputSchema = EventSchema.omit({
  id: true,
  htmlLink: true,
  organizer: true,
});

export type CreateEvent = z.infer<typeof CreateEventInputSchema>;

export const ColorsSchema = z.object({
  kind: z.string().optional(),
  updated: z.string().optional(),
  calendar: z
    .record(
      z.string(),
      z.object({
        background: z.string().optional(),
        foreground: z.string().optional(),
      })
    )
    .optional(),
  event: z
    .record(
      z.string(),
      z.object({
        background: z.string().optional(),
        foreground: z.string().optional(),
      })
    )
    .optional(),
});

export type Colors = z.infer<typeof ColorsSchema>;
