import { Context, Effect, Schema } from "effect";
import { z } from "zod";
import { APIError, GoogleCalendar as GoogleCalendarClient } from "./api-client";
import {
  recurrenceAfterSplit,
  sanitizeEventPayload,
  seriesTimes,
  splitRecurrence,
  withDeletedDays,
} from "./recurrence-utils";
import type {
  Calendar,
  Colors,
  CreateCalendar,
  CreateEvent,
  Event,
  EventChange,
  RecurrenceScope,
} from "./schema";
import {
  CalendarSchema,
  ColorsSchema,
  EventChangeSchema,
  EventSchema,
} from "./schema";

interface GoogleWatchChannelInput {
  address: string;
  expiration: string;
  id: string;
  token: string;
}

interface GoogleWatchChannelResult {
  expiration?: string;
  resourceId: string;
}

function getConferenceDataVersion(event: {
  conferenceData?: unknown;
}): number | undefined {
  return event.conferenceData ? 1 : undefined;
}

function summarizeEventForDebug(event: CreateEvent) {
  return {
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
 * What Kompose doesn't edit. An update replaces the whole event in Google,
 * which resets each of these it isn't sent, so a save sends Google's own copy:
 * the client's may be older, or from before it carried them.
 */
function settingsKeptInGoogle(event: Event) {
  return {
    attendees: event.attendees,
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
  currentEvent: Event
): CreateEvent {
  const kept = { ...event, ...settingsKeptInGoogle(currentEvent) };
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
    event: CreateEvent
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
  readonly listCalendars: () => Effect.Effect<
    Calendar[],
    GoogleApiError | GoogleCalendarZodError
  >;

  readonly listColors: () => Effect.Effect<
    Colors,
    GoogleApiError | GoogleCalendarZodError
  >;

  /**
   * What changed on a calendar since `cursor`, or all of it without one. A
   * series comes once, with the days that differ from it. `everything` says
   * that the calendar has no other events: Google also answers that way when
   * it no longer accepts the cursor.
   */
  readonly listEventChanges: (
    calendarId: string,
    cursor: string | null
  ) => Effect.Effect<
    { cursor: string; events: EventChange[]; everything: boolean },
    GoogleApiError | GoogleCalendarZodError
  >;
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
   * - `following`: an error, as Google moves a series only as a whole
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
    checkedMaster?: Event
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

const parseResponse = <T>(schema: z.ZodType<T>, response: unknown) =>
  Effect.try({
    try: () => schema.parse(response),
    catch: (cause) => new GoogleCalendarZodError({ cause }),
  });

function* listAllPages(
  request: (pageToken?: string) => Promise<{
    items?: unknown[];
    nextPageToken?: string;
    nextSyncToken?: string;
  }>
) {
  const items: unknown[] = [];
  let pageToken: string | undefined;
  let nextSyncToken: string | undefined;
  do {
    const currentPageToken = pageToken;
    const response = yield* Effect.tryPromise({
      try: () => request(currentPageToken),
      catch: (cause) => new GoogleApiError({ cause }),
    });
    items.push(...(response.items ?? []));
    pageToken = response.nextPageToken ?? undefined;
    ({ nextSyncToken } = response);
  } while (pageToken);
  return { items, nextSyncToken };
}

function watchChannelBody({
  address,
  expiration,
  id,
  token,
}: GoogleWatchChannelInput) {
  return { address, expiration, id, token, type: "web_hook" };
}

function getOccurrenceStart({
  originalStartTime,
  start,
}: Pick<Event, "originalStartTime" | "start">) {
  const iso =
    originalStartTime?.dateTime ??
    originalStartTime?.date ??
    start.dateTime ??
    start.date;
  if (!iso) {
    return Effect.fail(
      new GoogleApiError({
        cause: new Error("Event start is not a date or dateTime"),
      })
    );
  }
  return Effect.succeed(new Date(iso));
}

const parseWatchChannelResponse = (response: unknown) =>
  Effect.gen(function* () {
    const channel = yield* parseResponse(
      z.object({
        expiration: z.string().optional(),
        id: z.string().min(1),
        resourceId: z.string().min(1),
      }),
      response
    );

    return {
      expiration: channel.expiration,
      resourceId: channel.resourceId,
    } satisfies GoogleWatchChannelResult;
  });

const requireRecurringEvent = (event: Event) => {
  if (event.recurringEventId || event.recurrence?.length) {
    return Effect.void;
  }
  return Effect.fail(
    new GoogleApiError({
      cause: new Error("Cannot use recurrence scope for a non-recurring event"),
    })
  );
};

/**
 * A script or test that calls this reaches the real Google unless it sets
 * `GOOGLE_CALENDAR_BASE_URL` or replaces `fetch` first.
 */
export function makeGoogleCalendarService(
  accessToken: string
): GoogleCalendarService {
  const client = new GoogleCalendarClient({ accessToken });

  // --- Calendar Methods ---

  const listCalendars = Effect.fn("GoogleCalendar.listCalendars")(function* () {
    const { items } = yield* listAllPages((pageToken) =>
      client.users.me.calendarList.list({ maxResults: 250, pageToken })
    );

    return yield* parseResponse(z.array(CalendarSchema), items);
  });

  const listCalendarIds = Effect.fn("GoogleCalendar.listCalendarIds")(
    function* () {
      const calendars = yield* listCalendars();
      return [
        ...new Set(calendars.map((calendar) => calendar.id).filter(Boolean)),
      ];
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

    return yield* parseResponse(CalendarSchema, response);
  });

  const createCalendar = Effect.fn("GoogleCalendar.createCalendar")(function* (
    calendar: CreateCalendar
  ) {
    const response = yield* Effect.tryPromise({
      try: () => client.users.me.calendarList.create(calendar),
      catch: (cause) => new GoogleApiError({ cause }),
    });

    return yield* parseResponse(CalendarSchema, response);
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

    return yield* parseResponse(CalendarSchema, response);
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

  const watchCalendarList = Effect.fn("GoogleCalendar.watchCalendarList")(
    function* (channel: GoogleWatchChannelInput) {
      yield* Effect.annotateCurrentSpan("channelId", channel.id);
      const response = yield* Effect.tryPromise({
        try: () =>
          client.users.me.calendarList.watch(watchChannelBody(channel)),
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
          client.calendars.events.watch(calendarId, watchChannelBody(channel)),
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
    const { items } = yield* listAllPages((pageToken) =>
      client.calendars.events.list(calendarId, {
        timeMin,
        timeMax,
        singleEvents: true,
        orderBy: "startTime",
        maxResults: 2500,
        pageToken,
      })
    );

    return yield* parseResponse(z.array(EventSchema), items);
  });

  const listEventChanges = Effect.fn("GoogleCalendar.listEventChanges")(
    function* (calendarId: string, cursor: string | null) {
      yield* Effect.annotateCurrentSpan("calendarId", calendarId);
      // Google wants the same parameters with a cursor as without one.
      const list = Effect.fnUntraced(function* (syncToken?: string) {
        const pages = yield* listAllPages((pageToken) =>
          client.calendars.events.list(calendarId, {
            maxResults: 2500,
            pageToken,
            syncToken,
          })
        );
        return { ...pages, everything: !syncToken };
      });
      const { everything, items, nextSyncToken } = yield* list(
        cursor ?? undefined
      ).pipe(
        // Google no longer accepts this cursor.
        Effect.catchIf(
          ({ cause }) => cause instanceof APIError && cause.status === 410,
          () => list()
        )
      );
      return {
        cursor: yield* parseResponse(z.string(), nextSyncToken),
        events: yield* parseResponse(z.array(EventChangeSchema), items),
        everything,
      };
    }
  );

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

    return yield* parseResponse(EventSchema, response);
  });

  const createEventRequest = (calendarId: string, event: CreateEvent) => {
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
    event: CreateEvent
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.annotateCurrentSpan(
      "eventType",
      event.eventType ?? "default"
    );
    const response = yield* createEventRequest(calendarId, event);
    return yield* parseResponse(EventSchema, response);
  });

  const writeEventUpdate = (params: {
    calendarId: string;
    eventId: string;
    event: CreateEvent;
    scope: "this" | "all" | "following-truncate";
  }) =>
    Effect.gen(function* () {
      const { calendarId, eventId, event } = params;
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

      return yield* parseResponse(EventSchema, response);
    });

  const updateEventAll = (
    calendarId: string,
    event: CreateEvent,
    master: Event,
    currentEvent: Event
  ) =>
    Effect.gen(function* () {
      // One that no longer repeats takes the edited date too.
      const { start, end } =
        master.recurrence?.length === 0
          ? event
          : seriesTimes("all", master, currentEvent, event);
      const payload = sanitizeEventPayload({
        ...master,
        ...event,
        ...settingsKeptInGoogle(master),
        start,
        end,
        recurrence: event.recurrence ?? master.recurrence,
      });
      return yield* writeEventUpdate({
        calendarId,
        eventId: master.id,
        event: payload,
        scope: "all",
      });
    });

  /** Google keeps a day that was deleted alone as a cancelled one, not in the rule. */
  const getDeletedDays = (calendarId: string, seriesId: string, from: Date) =>
    Effect.tryPromise({
      try: () =>
        client.calendars.events.instances(seriesId, {
          calendarId,
          fields: "items(originalStartTime,status)",
          maxResults: 2500,
          showDeleted: true,
          timeMin: from.toISOString(),
        }),
      catch: (cause) => new GoogleApiError({ cause }),
    }).pipe(
      Effect.map(({ items }) =>
        (items ?? []).filter(({ status }) => status === "cancelled")
      )
    );

  const updateEventFollowing = (
    calendarId: string,
    event: CreateEvent,
    currentEvent: Event,
    master: Event
  ) =>
    Effect.gen(function* () {
      if (!master.recurrence) {
        return yield* Effect.fail(
          new GoogleApiError({
            cause: new Error("Event is not a recurring event"),
          })
        );
      }

      const occurrenceStart = yield* getOccurrenceStart(currentEvent);
      const masterStart = yield* getOccurrenceStart({ start: master.start });

      // With the repeat set to none, this one event goes on, as it is.
      const next =
        event.recurrence?.length === 0
          ? { ...currentEvent, id: master.id, recurrence: [] }
          : master;
      // First occurrence → "following" is the same as "all"
      if (occurrenceStart.getTime() <= masterStart.getTime()) {
        return yield* updateEventAll(calendarId, event, next, currentEvent);
      }

      const deleted = yield* getDeletedDays(
        calendarId,
        master.id,
        occurrenceStart
      );
      const originalRecurrence = [...master.recurrence];
      const { ended, rest } = splitRecurrence(
        originalRecurrence,
        master.start,
        occurrenceStart
      );
      const recurrence = recurrenceAfterSplit(
        event.recurrence ?? originalRecurrence,
        rest
      );

      const newSeriesPayload = sanitizeEventPayload({
        ...next,
        ...event,
        ...(next === master &&
          seriesTimes("following", master, currentEvent, event)),
        ...settingsKeptInGoogle(next),
        recurrence,
      });
      // The new series comes first: if Google stops answering half way, the
      // later events are there twice. The other way round they'd be gone. A
      // closed page stops nothing, as all of this is uninterruptible.
      const created = yield* createEvent(calendarId, {
        ...newSeriesPayload,
        recurrence: withDeletedDays(
          recurrence,
          deleted,
          currentEvent.originalStartTime ?? currentEvent.start,
          newSeriesPayload.start
        ),
      });
      yield* writeEventUpdate({
        calendarId,
        eventId: master.id,
        event: sanitizeEventPayload({ ...master, recurrence: ended }),
        scope: "following-truncate",
      }).pipe(
        Effect.catch((error) =>
          Effect.gen(function* () {
            // It may have ended with only the answer lost.
            const { recurrence: now } = yield* getEvent(calendarId, master.id);
            if (String(now) === String(originalRecurrence)) {
              yield* deleteEvent(calendarId, created.id, "all", created);
              return yield* Effect.fail(error);
            }
          })
        )
      );
      return created;
    }).pipe(Effect.uninterruptible);

  /**
   * The event that "this" writes to. An app shows a series it has just made as
   * one event until it has read the days: there "this" is the first day.
   */
  const getOccurrence = (calendarId: string, event: Event) =>
    Effect.gen(function* () {
      if (!event.recurrence?.length) {
        return event;
      }
      const { items } = yield* Effect.tryPromise({
        try: () => client.calendars.events.instances(event.id, { calendarId }),
        catch: (cause) => new GoogleApiError({ cause }),
      });
      // Not items[0]: once the first day is deleted, that's the second one.
      const firstDay = items?.find(
        ({ originalStartTime }) =>
          Date.parse(
            originalStartTime?.dateTime ?? originalStartTime?.date ?? ""
          ) === Date.parse(event.start.dateTime ?? event.start.date ?? "")
      );
      if (!firstDay) {
        return yield* Effect.fail(
          new GoogleApiError({
            cause: new Error("The series' first day is deleted"),
          })
        );
      }
      return yield* parseResponse(EventSchema, firstDay);
    });

  const updateEvent = Effect.fn("GoogleCalendar.updateEvent")(function* (
    calendarId: string,
    eventId: string,
    event: CreateEvent,
    scope: RecurrenceScope,
    currentEvent: Event,
    checkedMaster?: Event
  ) {
    yield* Effect.annotateCurrentSpan("calendarId", calendarId);
    yield* Effect.annotateCurrentSpan("eventId", eventId);
    yield* Effect.annotateCurrentSpan("scope", scope);
    switch (scope) {
      case "this": {
        // No app offers a new repeat for one day: this one still has a single
        // event, as it never heard that its last save made it a series. A drag
        // to all day or back isn't one: it only writes the end date anew.
        const occurrence =
          Boolean(event.start.date) === Boolean(currentEvent.start.date) &&
          event.recurrence?.some(
            (line) => !currentEvent.recurrence?.includes(line)
          )
            ? currentEvent
            : yield* getOccurrence(calendarId, currentEvent);
        return yield* writeEventUpdate({
          calendarId,
          eventId: occurrence.id,
          event: buildThisOccurrenceUpdatePayload(event, occurrence),
          scope,
        });
      }
      case "all": {
        const master = yield* getMasterRecurrence(calendarId, currentEvent);
        return yield* updateEventAll(calendarId, event, master, currentEvent);
      }
      case "following": {
        const master =
          checkedMaster ??
          (yield* getMasterRecurrence(calendarId, currentEvent));
        return yield* updateEventFollowing(
          calendarId,
          event,
          currentEvent,
          master
        );
      }
      default:
        return scope satisfies never;
    }
  });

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

      const occurrenceStart = yield* getOccurrenceStart(currentEvent);
      const { ended } = splitRecurrence(
        master.recurrence,
        master.start,
        occurrenceStart
      );

      yield* Effect.tryPromise({
        try: () =>
          client.calendars.events.update(master.id, {
            ...sanitizeEventPayload({
              ...master,
              recurrence: ended,
            }),
            calendarId,
          }),
        catch: (cause) => new GoogleApiError({ cause }),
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
      case "this": {
        // All of it, as an update replaces the event: Google's trash and an
        // email to its guests still say what it was.
        const { id, ...event } = yield* getOccurrence(calendarId, currentEvent);
        return yield* Effect.tryPromise({
          try: () =>
            client.calendars.events.update(id, {
              ...event,
              calendarId,
              status: "cancelled",
            }),
          catch: (cause) => new GoogleApiError({ cause }),
        }).pipe(Effect.asVoid);
      }
      case "all":
        return yield* Effect.tryPromise({
          try: () =>
            client.calendars.events.delete(
              currentEvent.recurringEventId || eventId,
              { calendarId }
            ),
          catch: (cause) => new GoogleApiError({ cause }),
        }).pipe(Effect.asVoid);
      case "following":
        return yield* deleteEventFollowing(calendarId, currentEvent);
      default:
        return scope satisfies never;
    }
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

      return yield* parseResponse(EventSchema, response);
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

    return yield* Effect.fail(
      new GoogleApiError({ cause: new Error("Invalid recurrence scope") })
    );
  });

  const listColors = Effect.fn("GoogleCalendar.listColors")(function* () {
    const response = yield* Effect.tryPromise({
      try: () => client.listColors.listColors(),
      catch: (cause) => new GoogleApiError({ cause }),
    });

    return yield* parseResponse(ColorsSchema, response);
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
    listEventChanges,
    listEvents,
    getEvent,
    createEvent,
    updateEvent,
    moveEvent,
    deleteEvent,
    listColors,
    watchCalendarList,
    watchCalendarEvents,
    stopWatch,
    getMasterRecurrence,
  };
}
