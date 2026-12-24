import { Context, Effect, Schema } from "effect";
import { z } from "zod";
import { GoogleCalendar as GoogleCalendarClient } from "./api-client";
import type { EventAnswer } from "./event-guests";
import { eventReply, withGuestChanges } from "./event-guests";
import {
  sanitizeEventPayload,
  truncateRecurrenceForFollowing,
} from "./recurrence-utils";
import type {
  Calendar,
  Colors,
  CreateCalendar,
  CreateEvent,
  Event,
  GuestChanges,
  RecurrenceScope,
  SendUpdates,
} from "./schema";
import { CalendarSchema, ColorsSchema, EventSchema } from "./schema";

interface GoogleWatchChannelInput {
  address: string;
  expiration: string;
  id: string;
  token: string;
}

interface GoogleWatchChannelResult {
  channelId: string;
  expiration?: string;
  resourceId: string;
}

function pickTimeZone(
  edited?: { timeZone?: string },
  master?: { timeZone?: string }
): string | undefined {
  return edited?.timeZone ?? master?.timeZone;
}

function extractDatePart(dateTime: string): string | null {
  const idx = dateTime.indexOf("T");
  return idx > 0 ? dateTime.slice(0, idx) : null;
}

function combineDateAndTime(
  master: { dateTime?: string; date?: string; timeZone?: string },
  edited: { dateTime?: string; date?: string; timeZone?: string }
): { dateTime?: string; date?: string; timeZone?: string } {
  // All-day: keep the master date
  if (master.date) {
    return { date: master.date };
  }
  if (!(master.dateTime && edited.dateTime)) {
    return {
      dateTime: edited.dateTime ?? master.dateTime,
      date: edited.date ?? master.date,
      timeZone: pickTimeZone(edited, master),
    };
  }

  const masterDatePart = extractDatePart(master.dateTime);
  if (!masterDatePart) {
    return {
      dateTime: edited.dateTime,
      timeZone: pickTimeZone(edited, master),
    };
  }
  const timePartWithOffset = edited.dateTime.slice(11);
  return {
    dateTime: `${masterDatePart}T${timePartWithOffset}`,
    timeZone: pickTimeZone(edited, master),
  };
}

function computeDurationMs(
  start?: { dateTime?: string },
  end?: { dateTime?: string }
): number | null {
  if (start?.dateTime && end?.dateTime) {
    const s = Date.parse(start.dateTime);
    const e = Date.parse(end.dateTime);
    if (!(Number.isNaN(s) || Number.isNaN(e))) {
      return e - s;
    }
  }
  return null;
}

function mergeStartEnd(
  masterStart: { dateTime?: string; date?: string; timeZone?: string },
  masterEnd: { dateTime?: string; date?: string; timeZone?: string },
  editedStart: { dateTime?: string; date?: string; timeZone?: string },
  editedEnd: { dateTime?: string; date?: string; timeZone?: string }
): {
  start: { dateTime?: string; date?: string; timeZone?: string };
  end: { dateTime?: string; date?: string; timeZone?: string };
} {
  // All-day: keep master dates
  if (masterStart.date || masterEnd.date) {
    return {
      start: { date: masterStart.date },
      end: { date: masterEnd.date },
    };
  }

  const mergedStart = combineDateAndTime(masterStart, editedStart);
  const durationMs =
    computeDurationMs(editedStart, editedEnd) ??
    computeDurationMs(masterStart, masterEnd);

  if (durationMs !== null && mergedStart.dateTime) {
    const startDate = new Date(mergedStart.dateTime);
    const endDate = new Date(startDate.getTime() + durationMs);
    return {
      start: mergedStart,
      end: {
        dateTime: endDate.toISOString(),
        timeZone: mergedStart.timeZone ?? pickTimeZone(editedEnd, masterEnd),
      },
    };
  }

  return {
    start: mergedStart,
    end: combineDateAndTime(masterEnd, editedEnd),
  };
}

function getConferenceDataVersion(event: {
  conferenceData?: unknown;
}): number | undefined {
  return event.conferenceData ? 1 : undefined;
}

function summarizeEventForDebug(event: CreateEvent) {
  return {
    summary: event.summary,
    eventType: event.eventType ?? "default",
    hasFocusTimeProperties: Boolean(event.focusTimeProperties),
    hasOutOfOfficeProperties: Boolean(event.outOfOfficeProperties),
    hasWorkingLocationProperties: Boolean(event.workingLocationProperties),
    recurrenceCount: event.recurrence?.length ?? 0,
    start: event.start,
    end: event.end,
  };
}

function logGoogleEventUpdateFailure(params: {
  operation: "create" | "update";
  calendarId: string;
  eventId?: string;
  scope?: string;
  event: CreateEvent;
  cause: unknown;
}) {
  console.error("[GoogleCalendar] Event mutation failed", {
    operation: params.operation,
    calendarId: params.calendarId,
    eventId: params.eventId,
    scope: params.scope,
    event: summarizeEventForDebug(params.event),
    cause: params.cause,
  });
}

/**
 * The guests, and settings Kompose doesn't show. An update replaces the whole
 * event in Google, which resets each of these it isn't sent, so a save sends
 * Google's own copy: the client's may be older, or from before it carried them.
 */
function settingsKeptInGoogle(event: Event, guests: GuestChanges | undefined) {
  return {
    attendees: guests
      ? withGuestChanges(event.attendees, guests)
      : event.attendees,
    guestsCanInviteOthers: event.guestsCanInviteOthers,
    guestsCanModify: event.guestsCanModify,
    guestsCanSeeOtherGuests: event.guestsCanSeeOtherGuests,
    reminders: event.reminders,
    transparency: event.transparency,
    visibility: event.visibility,
  };
}

function buildThisOccurrenceUpdatePayload(
  event: CreateEvent,
  currentEvent: Event,
  guests: GuestChanges | undefined
): CreateEvent {
  const kept = { ...event, ...settingsKeptInGoogle(currentEvent, guests) };
  if (!currentEvent.recurringEventId) {
    return kept;
  }

  const { recurrence: _recurrence, ...singleOccurrence } = kept;
  return {
    ...singleOccurrence,
    recurringEventId: currentEvent.recurringEventId,
    ...(currentEvent.originalStartTime
      ? { originalStartTime: currentEvent.originalStartTime }
      : {}),
  };
}

// -- Service Definition --

export interface GoogleCalendarService {
  readonly createCalendar: (
    calendar: CreateCalendar
  ) => Effect.Effect<Calendar, GoogleApiError | GoogleCalendarZodError>;
  readonly createEvent: (
    calendarId: string,
    event: CreateEvent,
    sendUpdates?: SendUpdates
  ) => Effect.Effect<Event, GoogleApiError | GoogleCalendarZodError>;
  readonly deleteCalendar: (
    calendarId: string
  ) => Effect.Effect<void, GoogleApiError>;
  /**
   * Delete an event, supporting recurring scopes.
   *
   * - `this`: cancels just the instance/eventId by setting status to "cancelled"
   * - `all`: deletes the series master
   * - `following`: truncates the original series at the occurrence date
   *
   * Non-recurring events accept `all`; only `following` requires a series.
   */
  readonly deleteEvent: (
    calendarId: string,
    eventId: string,
    scope: RecurrenceScope,
    currentEvent: Event,
    sendUpdates?: SendUpdates
  ) => Effect.Effect<void, GoogleApiError | GoogleCalendarZodError>;
  readonly getCalendar: (
    calendarId: string
  ) => Effect.Effect<Calendar, GoogleApiError | GoogleCalendarZodError>;
  readonly getEvent: (
    calendarId: string,
    eventId: string
  ) => Effect.Effect<Event, GoogleApiError | GoogleCalendarZodError>;
  readonly getMasterRecurrence: (
    calendarId: string,
    event: Event
  ) => Effect.Effect<Event, GoogleApiError | GoogleCalendarZodError>;
  readonly listCalendarIds: () => Effect.Effect<
    string[],
    GoogleApiError | GoogleCalendarZodError
  >;
  // Calendar Operations
  readonly listCalendars: () => Effect.Effect<
    Calendar[],
    GoogleApiError | GoogleCalendarZodError
  >;

  readonly listColors: () => Effect.Effect<
    Colors,
    GoogleApiError | GoogleCalendarZodError
  >;

  // Event Operations
  readonly listEvents: (
    calendarId: string,
    timeMin: string,
    timeMax: string
  ) => Effect.Effect<Event[], GoogleApiError | GoogleCalendarZodError>;
  /**
   * Move an event between calendars, supporting recurring scopes.
   *
   * - `this`: moves just the instance/eventId
   * - `all`: moves the series master
   * - `following`: truncates the original series and creates a new series in the destination
   *
   * If `scope !== \"this\"` and the event is not recurring, this returns an error.
   */
  readonly moveEvent: (
    calendarId: string,
    eventId: string,
    destinationCalendarId: string,
    scope: RecurrenceScope,
    currentEvent: Event,
    sendUpdates?: SendUpdates
  ) => Effect.Effect<Event, GoogleApiError | GoogleCalendarZodError>;
  /**
   * Answers the account's invitation to an event, or to its whole series.
   * Fails if the account isn't a guest.
   */
  readonly respondToEvent: (
    calendarId: string,
    event: Event,
    response: EventAnswer,
    scope: "this" | "all"
  ) => Effect.Effect<Event, GoogleApiError | GoogleCalendarZodError>;
  readonly stopWatch: (params: {
    channelId: string;
    resourceId: string;
  }) => Effect.Effect<void, GoogleApiError>;
  readonly updateCalendar: (
    calendarId: string,
    calendar: CreateCalendar
  ) => Effect.Effect<Calendar, GoogleApiError | GoogleCalendarZodError>;
  readonly updateEvent: (
    calendarId: string,
    eventId: string,
    event: CreateEvent,
    scope: RecurrenceScope,
    currentEvent: Event,
    guests?: GuestChanges
  ) => Effect.Effect<Event, GoogleApiError | GoogleCalendarZodError>;
  readonly watchCalendarEvents: (
    calendarId: string,
    channel: GoogleWatchChannelInput
  ) => Effect.Effect<
    GoogleWatchChannelResult,
    GoogleApiError | GoogleCalendarZodError
  >;
  readonly watchCalendarList: (
    channel: GoogleWatchChannelInput
  ) => Effect.Effect<
    GoogleWatchChannelResult,
    GoogleApiError | GoogleCalendarZodError
  >;
}

export class GoogleCalendar extends Context.Service<
  GoogleCalendar,
  GoogleCalendarService
>()("GoogleCalendar") {}

// -- Errors --

export class GoogleApiError extends Schema.TaggedError<GoogleApiError>()(
  "GoogleApiError",
  {
    cause: Schema.Unknown,
    message: Schema.optional(Schema.String),
  }
) {}

export class GoogleCalendarZodError extends Schema.TaggedError<GoogleCalendarZodError>()(
  "GoogleCalendarZodError",
  {
    cause: Schema.Unknown,
  }
) {}

// -- Implementation --

export function makeGoogleCalendarService(
  accessToken: string
): GoogleCalendarService {
  const client = new GoogleCalendarClient({ accessToken });

  // --- Calendar Methods ---

  const listCalendars = Effect.fn("GoogleCalendar.listCalendars")(function* () {
    const items: unknown[] = [];
    let pageToken: string | undefined;
    do {
      const currentPageToken = pageToken;
      const response = yield* Effect.tryPromise({
        try: () =>
          client.users.me.calendarList.list({
            maxResults: 250,
            pageToken: currentPageToken,
          }),
        catch: (cause) => new GoogleApiError({ cause }),
      });
      items.push(...(response.items ?? []));
      pageToken = response.nextPageToken ?? undefined;
    } while (pageToken);

    const parsed = z.array(CalendarSchema).safeParse(items);
    if (!parsed.success) {
      return yield* Effect.fail(
        new GoogleCalendarZodError({ cause: parsed.error })
      );
    }

    return parsed.data;
  });

  const listCalendarIds = Effect.fn("GoogleCalendar.listCalendarIds")(
    function* () {
      const calendars = yield* listCalendars();
      return Array.from(
        new Set(
          calendars
            .map((calendar) => calendar.id)
            .filter((id): id is string => Boolean(id))
        )
      );
    }
  );

  const getCalendar = Effect.fn("GoogleCalendar.getCalendar")(function* (
    calendarId: string
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    const response = yield* Effect.tryPromise({
      try: () => client.users.me.calendarList.retrieve(calendarId),
      catch: (cause) => new GoogleApiError({ cause }),
    });

    const parsed = CalendarSchema.safeParse(response);
    if (!parsed.success) {
      return yield* Effect.fail(
        new GoogleCalendarZodError({ cause: parsed.error })
      );
    }

    return parsed.data;
  });

  const createCalendar = Effect.fn("GoogleCalendar.createCalendar")(function* (
    calendar: CreateCalendar
  ) {
    const response = yield* Effect.tryPromise({
      try: () => client.users.me.calendarList.create(calendar),
      catch: (cause) => new GoogleApiError({ cause }),
    });

    const parsed = CalendarSchema.safeParse(response);
    if (!parsed.success) {
      return yield* Effect.fail(
        new GoogleCalendarZodError({ cause: parsed.error })
      );
    }

    return parsed.data;
  });

  const updateCalendar = Effect.fn("GoogleCalendar.updateCalendar")(function* (
    calendarId: string,
    calendar: CreateCalendar
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    const response = yield* Effect.tryPromise({
      try: () => client.users.me.calendarList.update(calendarId, calendar),
      catch: (cause) => new GoogleApiError({ cause }),
    });

    const parsed = CalendarSchema.safeParse(response);
    if (!parsed.success) {
      return yield* Effect.fail(
        new GoogleCalendarZodError({ cause: parsed.error })
      );
    }

    return parsed.data;
  });

  const deleteCalendar = Effect.fn("GoogleCalendar.deleteCalendar")(function* (
    calendarId: string
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.tryPromise({
      try: () => client.users.me.calendarList.delete(calendarId),
      catch: (cause) => new GoogleApiError({ cause }),
    });
  });

  const parseWatchChannelResponse = (response: unknown) =>
    Effect.gen(function* () {
      const parsed = z
        .object({
          expiration: z.string().optional(),
          id: z.string().min(1),
          resourceId: z.string().min(1),
        })
        .safeParse(response);

      if (!parsed.success) {
        return yield* Effect.fail(
          new GoogleCalendarZodError({ cause: parsed.error })
        );
      }

      return {
        channelId: parsed.data.id,
        expiration: parsed.data.expiration,
        resourceId: parsed.data.resourceId,
      } satisfies GoogleWatchChannelResult;
    });

  const watchCalendarList = Effect.fn("GoogleCalendar.watchCalendarList")(
    function* (channel: GoogleWatchChannelInput) {
      yield* Effect.annotateCurrentSpan("channelId", channel.id);
      const response = yield* Effect.tryPromise({
        try: () =>
          client.users.me.calendarList.watch({
            address: channel.address,
            expiration: channel.expiration,
            id: channel.id,
            token: channel.token,
            type: "web_hook",
          }),
        catch: (cause) => new GoogleApiError({ cause }),
      });

      return yield* parseWatchChannelResponse(response);
    }
  );

  const watchCalendarEvents = Effect.fn("GoogleCalendar.watchCalendarEvents")(
    function* (calendarId: string, channel: GoogleWatchChannelInput) {
      yield* Effect.annotateCurrentSpan("calendarId", calendarId);
      yield* Effect.annotateCurrentSpan("channelId", channel.id);
      const response = yield* Effect.tryPromise({
        try: () =>
          client.calendars.events.watch(calendarId, {
            address: channel.address,
            expiration: channel.expiration,
            id: channel.id,
            token: channel.token,
            type: "web_hook",
          }),
        catch: (cause) => new GoogleApiError({ cause }),
      });

      return yield* parseWatchChannelResponse(response);
    }
  );

  const stopWatch = Effect.fn("GoogleCalendar.stopWatch")(function* (params: {
    channelId: string;
    resourceId: string;
  }) {
    yield* Effect.annotateCurrentSpan("channelId", params.channelId);
    yield* Effect.annotateCurrentSpan("resourceId", params.resourceId);
    yield* Effect.tryPromise({
      try: () =>
        client.stopWatching.stopWatching({
          id: params.channelId,
          resourceId: params.resourceId,
        }),
      catch: (cause) => new GoogleApiError({ cause }),
    });
  });

  // --- Event Methods ---

  const listEvents = Effect.fn("GoogleCalendar.listEvents")(function* (
    calendarId: string,
    timeMin: string,
    timeMax: string
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    // Expanded recurring events can exceed one page; request the maximum and follow page tokens.
    const items: unknown[] = [];
    let pageToken: string | undefined;
    do {
      const currentPageToken = pageToken;
      const response = yield* Effect.tryPromise({
        try: () =>
          client.calendars.events.list(calendarId, {
            timeMin,
            timeMax,
            singleEvents: true,
            orderBy: "startTime",
            maxResults: 2500,
            pageToken: currentPageToken,
          }),
        catch: (cause) => new GoogleApiError({ cause }),
      });
      items.push(...(response.items ?? []));
      pageToken = response.nextPageToken ?? undefined;
    } while (pageToken);

    const parsed = z.array(EventSchema).safeParse(items);
    if (!parsed.success) {
      return yield* Effect.fail(
        new GoogleCalendarZodError({ cause: parsed.error })
      );
    }

    return parsed.data;
  });

  const parseEventResponse = (response: unknown) =>
    Effect.gen(function* () {
      const parsed = EventSchema.safeParse(response);
      if (!parsed.success) {
        return yield* Effect.fail(
          new GoogleCalendarZodError({ cause: parsed.error })
        );
      }
      return parsed.data;
    });

  const getEvent = Effect.fn("GoogleCalendar.getEvent")(function* (
    calendarId: string,
    eventId: string
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.annotateCurrentSpan("eventId", eventId);
    const response = yield* Effect.tryPromise({
      try: () => client.calendars.events.retrieve(eventId, { calendarId }),
      catch: (cause) => new GoogleApiError({ cause }),
    });

    return yield* parseEventResponse(response);
  });

  const createEventRequest = (
    calendarId: string,
    event: CreateEvent,
    sendUpdates: SendUpdates | undefined
  ) => {
    const conferenceDataVersion = getConferenceDataVersion(event);
    return Effect.tryPromise({
      try: () =>
        client.calendars.events.create(calendarId, {
          ...event,
          sendUpdates,
          ...(conferenceDataVersion ? { conferenceDataVersion } : {}),
        }),
      catch: (cause) => {
        logGoogleEventUpdateFailure({
          operation: "create",
          calendarId,
          event,
          cause,
        });
        return new GoogleApiError({ cause });
      },
    });
  };

  const createEvent = Effect.fn("GoogleCalendar.createEvent")(function* (
    calendarId: string,
    event: CreateEvent,
    sendUpdates?: SendUpdates
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.annotateCurrentSpan(
      "eventType",
      event.eventType ?? "default"
    );
    const response = yield* createEventRequest(calendarId, event, sendUpdates);
    return yield* parseEventResponse(response);
  });

  const writeEventUpdate = (params: {
    calendarId: string;
    eventId: string;
    event: CreateEvent;
    scope: "this" | "all" | "following-truncate";
    sendUpdates: SendUpdates | undefined;
  }) =>
    Effect.gen(function* () {
      const { calendarId, eventId, event, sendUpdates } = params;
      yield* Effect.annotateCurrentSpan(
        "eventType",
        event.eventType ?? "default"
      );
      const conferenceDataVersion = getConferenceDataVersion(event);
      const response = yield* Effect.tryPromise({
        try: () =>
          client.calendars.events.update(eventId, {
            ...event,
            calendarId,
            sendUpdates,
            ...(conferenceDataVersion ? { conferenceDataVersion } : {}),
          }),
        catch: (cause) => {
          logGoogleEventUpdateFailure({
            ...params,
            operation: "update",
            cause,
          });
          return new GoogleApiError({ cause });
        },
      });

      return yield* parseEventResponse(response);
    });

  const updateEventAll = (
    calendarId: string,
    event: CreateEvent,
    master: Event,
    guests: GuestChanges | undefined
  ) =>
    Effect.gen(function* () {
      // Preserve the master date, but apply edited times and duration.
      const { start: mergedStart, end: mergedEnd } = mergeStartEnd(
        master.start,
        master.end,
        event.start,
        event.end
      );

      const recurrence = event.recurrence?.length
        ? event.recurrence
        : master.recurrence;
      const payload = sanitizeEventPayload({
        ...master,
        ...event,
        ...settingsKeptInGoogle(master, guests),
        start: mergedStart,
        end: mergedEnd,
        recurrence,
      });
      return yield* writeEventUpdate({
        calendarId,
        eventId: master.id,
        event: payload,
        scope: "all",
        sendUpdates: guests?.sendUpdates,
      });
    });

  const updateEventFollowing = (
    calendarId: string,
    event: CreateEvent,
    currentEvent: Event,
    guests: GuestChanges | undefined
  ) =>
    Effect.gen(function* () {
      const master = yield* getMasterRecurrence(calendarId, currentEvent);
      if (!master.recurrence) {
        return yield* Effect.fail(
          new GoogleApiError({
            cause: new Error("Event is not a recurring event"),
          })
        );
      }

      const startIso =
        currentEvent.originalStartTime?.dateTime ??
        currentEvent.originalStartTime?.date ??
        currentEvent.start.dateTime ??
        currentEvent.start.date;
      const masterStartIso = master.start.dateTime ?? master.start.date;

      if (!(startIso && masterStartIso)) {
        return yield* Effect.fail(
          new GoogleApiError({
            cause: new Error("Event start is not a date or dateTime"),
          })
        );
      }

      const occurrenceStart = new Date(startIso);
      const masterStart = new Date(masterStartIso);

      // First occurrence → "following" is the same as "all"
      if (occurrenceStart.getTime() <= masterStart.getTime()) {
        return yield* updateEventAll(calendarId, event, master, guests);
      }

      const originalRecurrence = [...master.recurrence];
      const recurrence = event.recurrence?.length
        ? event.recurrence
        : master.recurrence;

      const truncatedRecurrence = truncateRecurrenceForFollowing(
        master.recurrence,
        occurrenceStart,
        Boolean(master.start.date)
      );

      const truncatedPayload = sanitizeEventPayload({
        ...master,
        recurrence: truncatedRecurrence,
      });
      yield* writeEventUpdate({
        calendarId,
        eventId: master.id,
        event: truncatedPayload,
        scope: "following-truncate",
        sendUpdates: guests?.sendUpdates,
      });

      const newSeriesPayload = sanitizeEventPayload({
        ...master,
        ...event,
        ...settingsKeptInGoogle(master, guests),
        recurrence,
      });
      const createRequest = createEventRequest(
        calendarId,
        newSeriesPayload,
        guests?.sendUpdates
      );

      const restorePayload = sanitizeEventPayload({
        ...master,
        recurrence: originalRecurrence,
      });
      const restoreConferenceDataVersion =
        getConferenceDataVersion(restorePayload);

      const restoreMasterRecurrence = Effect.tryPromise({
        try: () =>
          client.calendars.events.update(master.id, {
            ...restorePayload,
            calendarId,
            sendUpdates: guests?.sendUpdates,
            ...(restoreConferenceDataVersion
              ? { conferenceDataVersion: restoreConferenceDataVersion }
              : {}),
          }),
        catch: (restoreCause) => new GoogleApiError({ cause: restoreCause }),
      }).pipe(
        Effect.catch(() => Effect.succeed(undefined)),
        Effect.asVoid
      );

      const createResponse = yield* createRequest.pipe(
        Effect.catch((createError) =>
          // Best-effort rollback; keep the create failure even if restoring recurrence fails.
          restoreMasterRecurrence.pipe(Effect.andThen(Effect.fail(createError)))
        )
      );

      return yield* parseEventResponse(createResponse);
    });

  const updateEvent = Effect.fn("GoogleCalendar.updateEvent")(function* (
    calendarId: string,
    eventId: string,
    event: CreateEvent,
    scope: RecurrenceScope,
    currentEvent: Event,
    guests?: GuestChanges
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.annotateCurrentSpan("eventId", eventId);
    yield* Effect.annotateCurrentSpan("scope", scope);
    switch (scope) {
      case "this":
        return yield* writeEventUpdate({
          calendarId,
          eventId,
          event: buildThisOccurrenceUpdatePayload(event, currentEvent, guests),
          scope,
          sendUpdates: guests?.sendUpdates,
        });
      case "all": {
        const master = yield* getMasterRecurrence(calendarId, currentEvent);
        return yield* updateEventAll(calendarId, event, master, guests);
      }
      case "following":
        return yield* updateEventFollowing(
          calendarId,
          event,
          currentEvent,
          guests
        );
      default:
        return yield* Effect.fail(
          new GoogleApiError({ cause: new Error("Invalid recurrence scope") })
        );
    }
  });

  const respondToEvent = Effect.fn("GoogleCalendar.respondToEvent")(function* (
    calendarId: string,
    event: Event,
    response: EventAnswer,
    scope: "this" | "all"
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.annotateCurrentSpan("eventId", event.id);
    yield* Effect.annotateCurrentSpan("scope", scope);
    const email = event.attendees?.find((guest) => guest.self)?.email;
    if (!email) {
      return yield* Effect.fail(
        new GoogleApiError({
          cause: new Error("The account is not a guest of this event"),
        })
      );
    }
    const answer = (eventId: string) =>
      Effect.tryPromise({
        try: () =>
          client.calendars.events.patch(eventId, {
            attendees: [{ email, responseStatus: response }],
            // Google then changes this guest's answer and keeps the others.
            attendeesOmitted: true,
            calendarId,
            sendUpdates: "all",
          }),
        catch: (cause) => new GoogleApiError({ cause }),
      }).pipe(Effect.flatMap(parseEventResponse));

    let meeting = event;
    if (scope === "all" && event.recurringEventId) {
      yield* answer(event.recurringEventId);
      // One answered on its own before can keep that answer, and this is the
      // one the user answered from.
      meeting = yield* getEvent(calendarId, event.id);
    }
    // The answer it already has would only email the organizer again.
    return eventReply(meeting) === response ? meeting : yield* answer(event.id);
  });

  const requireRecurringEvent = (event: Event) => {
    if (event.recurringEventId || event.recurrence?.length) {
      return Effect.void;
    }
    return Effect.fail(
      new GoogleApiError({
        cause: new Error(
          "Cannot use recurrence scope for a non-recurring event"
        ),
      })
    );
  };

  const deleteEventFollowing = (
    calendarId: string,
    currentEvent: Event,
    sendUpdates: SendUpdates | undefined
  ) =>
    Effect.gen(function* () {
      yield* requireRecurringEvent(currentEvent);
      const master = yield* getMasterRecurrence(calendarId, currentEvent);
      if (!master.recurrence?.length) {
        return yield* Effect.fail(
          new GoogleApiError({
            cause: new Error("Event is not a recurring event"),
          })
        );
      }

      const originalStartIso =
        currentEvent.originalStartTime?.dateTime ??
        currentEvent.originalStartTime?.date ??
        currentEvent.start.dateTime ??
        currentEvent.start.date;

      if (!originalStartIso) {
        return yield* Effect.fail(
          new GoogleApiError({
            cause: new Error("Event start is not a date or dateTime"),
          })
        );
      }

      const occurrenceStart = new Date(originalStartIso);

      const truncatedRecurrence = truncateRecurrenceForFollowing(
        master.recurrence,
        occurrenceStart,
        Boolean(master.start.date)
      );

      yield* Effect.tryPromise({
        try: () =>
          client.calendars.events.update(master.id, {
            ...sanitizeEventPayload({
              ...master,
              recurrence: truncatedRecurrence,
            }),
            calendarId,
            sendUpdates,
          }),
        catch: (cause) => new GoogleApiError({ cause }),
      });
    });

  const deleteEvent = Effect.fn("GoogleCalendar.deleteEvent")(function* (
    calendarId: string,
    eventId: string,
    scope: RecurrenceScope,
    currentEvent: Event,
    sendUpdates?: SendUpdates
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.annotateCurrentSpan("eventId", eventId);
    yield* Effect.annotateCurrentSpan("scope", scope);
    switch (scope) {
      case "this":
        // Not an update, which replaces the event: it would lose its title,
        // place, notes and guests as it's cancelled.
        return yield* Effect.tryPromise({
          try: () =>
            client.calendars.events.patch(eventId, {
              calendarId,
              sendUpdates,
              status: "cancelled",
            }),
          catch: (cause) => new GoogleApiError({ cause }),
        }).pipe(Effect.asVoid);
      case "all":
        return yield* Effect.tryPromise({
          try: () =>
            client.calendars.events.delete(
              currentEvent.recurringEventId || eventId,
              { calendarId, sendUpdates }
            ),
          catch: (cause) => new GoogleApiError({ cause }),
        }).pipe(Effect.asVoid);
      case "following":
        return yield* deleteEventFollowing(
          calendarId,
          currentEvent,
          sendUpdates
        );
      default:
        return yield* Effect.fail(
          new GoogleApiError({ cause: new Error("Invalid recurrence scope") })
        );
    }
  });

  const moveSingleEvent = Effect.fn("GoogleCalendar.moveSingleEvent")(
    function* (
      calendarId: string,
      eventId: string,
      destinationCalendarId: string,
      sendUpdates: SendUpdates | undefined
    ) {
      yield* Effect.annotateCurrentSpan("calendarId", calendarId);
      yield* Effect.annotateCurrentSpan("eventId", eventId);
      yield* Effect.annotateCurrentSpan(
        "destinationCalendarId",
        destinationCalendarId
      );
      const response = yield* Effect.tryPromise({
        try: () =>
          client.calendars.events.move(eventId, {
            calendarId,
            destination: destinationCalendarId,
            sendUpdates,
          }),
        catch: (cause) => new GoogleApiError({ cause }),
      });

      return yield* parseEventResponse(response);
    }
  );

  const moveEvent = Effect.fn("GoogleCalendar.moveEvent")(function* (
    calendarId: string,
    eventId: string,
    destinationCalendarId: string,
    scope: RecurrenceScope,
    currentEvent: Event,
    sendUpdates?: SendUpdates
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.annotateCurrentSpan("eventId", eventId);
    yield* Effect.annotateCurrentSpan(
      "destinationCalendarId",
      destinationCalendarId
    );
    yield* Effect.annotateCurrentSpan("scope", scope);
    if (scope === "this") {
      return yield* moveSingleEvent(
        calendarId,
        eventId,
        destinationCalendarId,
        sendUpdates
      );
    }

    yield* requireRecurringEvent(currentEvent);
    if (scope === "all") {
      return yield* moveSingleEvent(
        calendarId,
        currentEvent.recurringEventId || currentEvent.id,
        destinationCalendarId,
        sendUpdates
      );
    }

    if (scope === "following") {
      const master = yield* getMasterRecurrence(calendarId, currentEvent);
      if (!master.recurrence?.length) {
        return yield* Effect.fail(
          new GoogleApiError({
            cause: new Error("Event is not a recurring event"),
          })
        );
      }

      const originalStartIso =
        currentEvent.originalStartTime?.dateTime ??
        currentEvent.originalStartTime?.date ??
        currentEvent.start.dateTime ??
        currentEvent.start.date;

      if (!originalStartIso) {
        return yield* Effect.fail(
          new GoogleApiError({
            cause: new Error("Event start is not a date or dateTime"),
          })
        );
      }

      const occurrenceStart = new Date(originalStartIso);

      // 1) Cut off the original series up to the edited occurrence.
      const originalRecurrence = [...master.recurrence];
      const truncatedRecurrence = truncateRecurrenceForFollowing(
        master.recurrence,
        occurrenceStart,
        Boolean(master.start.date)
      );

      const truncatedMasterResponse = yield* Effect.tryPromise({
        try: () =>
          client.calendars.events.update(master.id, {
            ...sanitizeEventPayload({
              ...master,
              recurrence: truncatedRecurrence,
            }),
            calendarId,
            sendUpdates,
          }),
        catch: (cause) => new GoogleApiError({ cause }),
      });

      yield* parseEventResponse(truncatedMasterResponse);

      // 2) Create a new series in the destination calendar starting at this occurrence.
      const newSeriesPayload = sanitizeEventPayload({
        ...master,
        ...currentEvent,
        recurrence: master.recurrence,
      });

      const restoreMasterRecurrence = Effect.tryPromise({
        try: () =>
          client.calendars.events.update(master.id, {
            ...sanitizeEventPayload({
              ...master,
              recurrence: originalRecurrence,
            }),
            calendarId,
            sendUpdates,
          }),
        catch: (restoreCause) => new GoogleApiError({ cause: restoreCause }),
      }).pipe(
        Effect.catch(() => Effect.succeed(undefined)),
        Effect.asVoid
      );

      const createResponse = yield* Effect.tryPromise({
        try: () =>
          client.calendars.events.create(destinationCalendarId, {
            ...newSeriesPayload,
            sendUpdates,
          }),
        catch: (cause) => new GoogleApiError({ cause }),
      }).pipe(
        Effect.catch((createError) =>
          // Best-effort rollback; keep the create failure even if restoring recurrence fails.
          restoreMasterRecurrence.pipe(Effect.andThen(Effect.fail(createError)))
        )
      );

      return yield* parseEventResponse(createResponse);
    }

    return yield* Effect.fail(
      new GoogleApiError({ cause: new Error("Invalid recurrence scope") })
    );
  });

  const listColors = Effect.fn("GoogleCalendar.listColors")(function* () {
    const response = yield* Effect.tryPromise({
      try: () => client.listColors.listColors(),
      catch: (cause) => new GoogleApiError({ cause }),
    });

    const parsed = ColorsSchema.safeParse(response);
    if (!parsed.success) {
      return yield* Effect.fail(
        new GoogleCalendarZodError({ cause: parsed.error })
      );
    }

    return parsed.data;
  });

  const getMasterRecurrence = Effect.fn("GoogleCalendar.getMasterRecurrence")(
    function* (calendarId: string, event: Event) {
      yield* Effect.annotateCurrentSpan("calendarId", calendarId);
      if (event.recurringEventId) {
        return yield* getEvent(calendarId, event.recurringEventId);
      }
      if (!event.recurrence) {
        return yield* Effect.fail(
          new GoogleApiError({
            cause: new Error("Event is not a recurring event"),
          })
        );
      }
      return event;
    }
  );

  return {
    listCalendars,
    listCalendarIds,
    getCalendar,
    createCalendar,
    updateCalendar,
    deleteCalendar,
    listEvents,
    getEvent,
    createEvent,
    updateEvent,
    moveEvent,
    deleteEvent,
    respondToEvent,
    listColors,
    watchCalendarList,
    watchCalendarEvents,
    stopWatch,
    getMasterRecurrence,
  };
}
