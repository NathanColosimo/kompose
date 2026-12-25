import { z } from "zod";

const googleEventOpaqueObjectSchema = z.record(z.string(), z.unknown());
const gmailGeneratedEventDescriptionMarker =
  "This event was created from an email you received in Gmail.";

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
  iCalUID: z.string().optional(),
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

  // Settings Kompose doesn't show, read so a save can send them back.
  transparency: z.string().optional(),
  visibility: z.string().optional(),
  guestsCanInviteOthers: z.boolean().optional(),
  guestsCanModify: z.boolean().optional(),
  guestsCanSeeOtherGuests: z.boolean().optional(),
  reminders: z
    .object({
      useDefault: z.boolean().optional(),
      overrides: z
        .array(z.object({ method: z.string(), minutes: z.number() }))
        .optional(),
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

/** What Google gives of one meeting of a series that was deleted alone. */
export const DeletedMeetingSchema = EventSchema.pick({
  originalStartTime: true,
  recurringEventId: true,
})
  .required()
  .extend({ status: z.literal("cancelled") });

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

export const CreateEventInputSchema = EventSchema.omit({
  id: true,
  htmlLink: true,
  iCalUID: true,
  organizer: true,
});

export type CreateEvent = z.infer<typeof CreateEventInputSchema>;

const textChangeSchema = z.string().nullable().optional();

/** What a save changes in an event: null clears a field, one left out stays. */
export const EventChangesSchema = EventSchema.pick({
  conferenceData: true,
})
  .extend({
    colorId: textChangeSchema,
    description: textChangeSchema,
    end: EventSchema.shape.end.optional(),
    location: textChangeSchema,
    recurrence: z.array(z.string()).min(1).nullable().optional(),
    start: EventSchema.shape.start.optional(),
    summary: textChangeSchema,
  })
  .refine(({ end, start }) => !end === !start, {
    message: "A new time needs both its start and its end.",
  });

export type EventChanges = z.infer<typeof EventChangesSchema>;

/** A new event can come with its ID, in the form Google takes. */
export const NewEventInputSchema = CreateEventInputSchema.extend({
  id: z
    .string()
    .regex(/^[0-9a-v]{5,1024}$/u)
    .optional(),
});
export type NewEvent = z.infer<typeof NewEventInputSchema>;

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
