import { Context, Effect, Schema } from "effect";
import { z } from "zod";
import {
  APIError,
  ConflictError,
  GoogleCalendar as GoogleCalendarClient,
} from "./api-client";
import { startingOn, withChanges } from "./event-changes";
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
  EventChanges,
  NewEvent,
  RecurrenceScope,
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

function getConferenceDataVersion(event: {
  conferenceData?: unknown;
}): number | undefined {
  return event.conferenceData ? 1 : undefined;
}

/** What a create or a change sends. */
type EventWrite = EventChanges & Partial<Omit<CreateEvent, keyof EventChanges>>;

function summarizeEventForDebug(event: EventWrite) {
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
  event: EventWrite;
  cause: unknown;
}) {
  console.error("[GoogleCalendar] Event mutation failed", {
    operation: params.operation,
    calendarId: params.calendarId,
    eventId: params.eventId,
    event: summarizeEventForDebug(params.event),
    cause: params.cause,
  });
}

/** Both forms, so that a time made all day, or timed, loses the other one. */
const wholeTime = ({ date, dateTime, ...rest }: Event["start"]) => ({
  ...rest,
  date: date ?? null,
  dateTime: dateTime ?? null,
});

/**
 * Google's docs don't say whether null clears these, so a save after which
 * one is still there fails. One meeting may show its series' value instead.
 */
function isCleared(changes: EventChanges, saved: Event) {
  const texts = ["colorId", "description", "location", "summary"] as const;
  return (
    (Boolean(saved.recurringEventId) ||
      texts.every((field) => changes[field] !== null || !saved[field])) &&
    (!changes.start || !changes.start.date === !saved.start.date)
  );
}

// -- Service Definition --

export interface GoogleCalendarService {
  readonly createCalendar: (
    calendar: CreateCalendar
  ) => Effect.Effect<Calendar, GoogleApiError | GoogleCalendarZodError>;
  readonly createEvent: (
    calendarId: string,
    event: NewEvent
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
    currentEvent: Event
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
    currentEvent: Event
  ) => Effect.Effect<Event, GoogleApiError | GoogleCalendarZodError>;
  /**
   * Brings a deleted event back as Google kept it, with its ID and meeting
   * link. Also a series, by its own ID, or one occurrence. "On the
   * organizer's calendar, cancelled events continue to expose event details
   * […] so that they can be restored", but "will eventually disappear":
   * https://developers.google.com/workspace/calendar/api/v3/reference/events#status
   */
  readonly restoreEvent: (
    calendarId: string,
    eventId: string
  ) => Effect.Effect<void, GoogleApiError | GoogleEventGoneError>;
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
    changes: EventChanges,
    scope: RecurrenceScope,
    currentEvent: Event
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

/** Google no longer keeps the deleted event. */
export class GoogleEventGoneError extends Schema.TaggedError<GoogleEventGoneError>()(
  "GoogleEventGoneError",
  { cause: Schema.Unknown }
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

  const createEventRequest = (calendarId: string, event: NewEvent) => {
    const conferenceDataVersion = getConferenceDataVersion(event);
    return Effect.tryPromise({
      try: () =>
        client.calendars.events.create(calendarId, {
          ...event,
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
    event: NewEvent
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.annotateCurrentSpan(
      "eventType",
      event.eventType ?? "default"
    );
    const { id } = event;
    const created = createEventRequest(calendarId, event).pipe(
      Effect.flatMap(parseEventResponse)
    );
    return yield* id
      ? created.pipe(
          // Taken: Google made it on a try whose answer was lost.
          Effect.catchIf(
            ({ cause }) => cause instanceof ConflictError,
            () => getEvent(calendarId, id)
          )
        )
      : created;
  });

  const patchEvent = (
    calendarId: string,
    eventId: string,
    changes: EventWrite
  ) =>
    Effect.gen(function* () {
      const { end, start } = changes;
      const response = yield* Effect.tryPromise({
        try: () =>
          client.calendars.events.patch(eventId, {
            ...changes,
            ...(start && end
              ? { end: wholeTime(end), start: wholeTime(start) }
              : {}),
            calendarId,
            conferenceDataVersion: getConferenceDataVersion(changes),
          }),
        catch: (cause) => {
          logGoogleEventUpdateFailure({
            operation: "update",
            calendarId,
            eventId,
            event: changes,
            cause,
          });
          return new GoogleApiError({ cause });
        },
      });
      const saved = yield* parseEventResponse(response);
      if (!isCleared(changes, saved)) {
        return yield* Effect.fail(
          new GoogleApiError({
            cause: new Error("Google kept a field that was cleared"),
          })
        );
      }
      return saved;
    });

  /** A new time applies to the series' first event, which keeps its date. */
  const updateEventAll = (
    calendarId: string,
    { end, recurrence, start, ...changes }: EventChanges,
    master: Event
  ) =>
    patchEvent(calendarId, master.id, {
      ...changes,
      ...(start && end ? startingOn({ end, start }, master.start) : {}),
      ...(recurrence?.length ? { recurrence } : {}),
    });

  const updateEventFollowing = (
    calendarId: string,
    changes: EventChanges,
    currentEvent: Event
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

      const seriesStart = currentEvent.originalStartTime ?? currentEvent.start;
      const startIso = seriesStart.dateTime ?? seriesStart.date;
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
        return yield* updateEventAll(calendarId, changes, master);
      }

      const recurrence = changes.recurrence?.length
        ? changes.recurrence
        : master.recurrence;

      const truncatedRecurrence = truncateRecurrenceForFollowing(
        master.recurrence,
        occurrenceStart,
        Boolean(master.start.date)
      );

      yield* patchEvent(calendarId, master.id, {
        recurrence: truncatedRecurrence,
      });

      const createRequest = createEventRequest(
        calendarId,
        sanitizeEventPayload({
          // The series' own time: this one's may have been moved.
          ...withChanges(
            { ...master, ...startingOn(master, seriesStart) },
            changes
          ),
          recurrence,
        })
      );

      const restoreMasterRecurrence = patchEvent(calendarId, master.id, {
        recurrence: master.recurrence,
      }).pipe(Effect.ignore);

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
    changes: EventChanges,
    scope: RecurrenceScope,
    currentEvent: Event
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.annotateCurrentSpan("eventId", eventId);
    yield* Effect.annotateCurrentSpan("scope", scope);
    switch (scope) {
      case "this":
        return yield* patchEvent(calendarId, eventId, {
          ...changes,
          ...(currentEvent.recurringEventId
            ? {
                originalStartTime: currentEvent.originalStartTime,
                recurrence: undefined,
                recurringEventId: currentEvent.recurringEventId,
              }
            : {}),
        });
      case "all": {
        const master = yield* getMasterRecurrence(calendarId, currentEvent);
        return yield* updateEventAll(calendarId, changes, master);
      }
      case "following":
        return yield* updateEventFollowing(calendarId, changes, currentEvent);
      default:
        return yield* Effect.fail(
          new GoogleApiError({ cause: new Error("Invalid recurrence scope") })
        );
    }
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

  const deleteEventFollowing = (calendarId: string, currentEvent: Event) =>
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

      yield* patchEvent(calendarId, master.id, {
        recurrence: truncatedRecurrence,
      });
    });

  const deleteEvent = Effect.fn("GoogleCalendar.deleteEvent")(function* (
    calendarId: string,
    eventId: string,
    scope: RecurrenceScope,
    currentEvent: Event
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
              status: "cancelled",
            }),
          catch: (cause) => new GoogleApiError({ cause }),
        }).pipe(Effect.asVoid);
      case "all":
        return yield* Effect.tryPromise({
          try: () =>
            client.calendars.events.delete(
              currentEvent.recurringEventId || eventId,
              { calendarId }
            ),
          catch: (cause) => new GoogleApiError({ cause }),
        }).pipe(
          // Gone: deleted on a try whose answer was lost.
          Effect.catchIf(
            ({ cause }) => cause instanceof APIError && cause.status === 410,
            () => Effect.void
          ),
          Effect.asVoid
        );
      case "following":
        return yield* deleteEventFollowing(calendarId, currentEvent);
      default:
        return yield* Effect.fail(
          new GoogleApiError({ cause: new Error("Invalid recurrence scope") })
        );
    }
  });

  const restoreEvent = Effect.fn("GoogleCalendar.restoreEvent")(function* (
    calendarId: string,
    eventId: string
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.annotateCurrentSpan("eventId", eventId);
    yield* Effect.tryPromise({
      try: () =>
        client.calendars.events.patch(eventId, {
          calendarId,
          status: "confirmed",
        }),
      catch: (cause) =>
        cause instanceof APIError &&
        (cause.status === 404 || cause.status === 410)
          ? new GoogleEventGoneError({ cause })
          : new GoogleApiError({ cause }),
    });
  });

  const moveSingleEvent = Effect.fn("GoogleCalendar.moveSingleEvent")(
    function* (
      calendarId: string,
      eventId: string,
      destinationCalendarId: string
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
    currentEvent: Event
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.annotateCurrentSpan("eventId", eventId);
    yield* Effect.annotateCurrentSpan(
      "destinationCalendarId",
      destinationCalendarId
    );
    yield* Effect.annotateCurrentSpan("scope", scope);
    if (scope === "this") {
      return yield* moveSingleEvent(calendarId, eventId, destinationCalendarId);
    }

    yield* requireRecurringEvent(currentEvent);
    if (scope === "all") {
      return yield* moveSingleEvent(
        calendarId,
        currentEvent.recurringEventId || currentEvent.id,
        destinationCalendarId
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
      const truncatedRecurrence = truncateRecurrenceForFollowing(
        master.recurrence,
        occurrenceStart,
        Boolean(master.start.date)
      );

      yield* patchEvent(calendarId, master.id, {
        recurrence: truncatedRecurrence,
      });

      // 2) Create a new series in the destination calendar starting at this occurrence.
      const newSeriesPayload = sanitizeEventPayload({
        ...master,
        ...currentEvent,
        recurrence: master.recurrence,
      });

      const restoreMasterRecurrence = patchEvent(calendarId, master.id, {
        recurrence: master.recurrence,
      }).pipe(Effect.ignore);

      const createResponse = yield* Effect.tryPromise({
        try: () =>
          client.calendars.events.create(
            destinationCalendarId,
            newSeriesPayload
          ),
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
    restoreEvent,
    listColors,
    watchCalendarList,
    watchCalendarEvents,
    stopWatch,
    getMasterRecurrence,
  };
}
