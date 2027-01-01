import type { Transaction } from "@kompose/db";
import { Database } from "@kompose/db";
import { account } from "@kompose/db/schema/auth";
import type {
  CalendarAccess,
  CalendarEventType,
  EventGuest,
  EventReminder,
} from "@kompose/db/schema/calendar";
import { calendarEventTable, calendarTable } from "@kompose/db/schema/calendar";
import { connectionTable } from "@kompose/db/schema/connection";
import type { GoogleCalendarService } from "@kompose/google-cal/client";
import { makeGoogleCalendarService } from "@kompose/google-cal/client";
import { extractMeetingLink } from "@kompose/google-cal/meeting";
import type {
  Calendar,
  Colors,
  Event,
  EventChange,
} from "@kompose/google-cal/schema";
import { isGoogleEventFromGmail } from "@kompose/google-cal/schema";
import type { PluginId } from "@kompose/plugins";
import type { SQL } from "drizzle-orm";
import { and, eq, getColumns, inArray, notInArray, sql } from "drizzle-orm";
import { Array as Arr, Effect, Schema } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import type { LinkedAccount } from "../../lib/linked-account";
import { getLinkedAccessToken } from "../../lib/linked-account";
import { claimRecentSync } from "../../lib/recent-sync";
import { GoogleCalendarCacheService } from "./cache";

const GOOGLE_PLUGIN = "google-calendar" satisfies PluginId;

/** Postgres takes 65,535 parameters in one statement, and an event has 24. */
const ROWS_PER_STATEMENT = 1000;

/** How many of an account's calendars sync at once. */
const CALENDARS_AT_ONCE = 4;

/** Calendars or events that Postgres didn't store. */
class CalendarSaveError extends Schema.TaggedError<CalendarSaveError>()(
  "CalendarSaveError",
  { message: Schema.String }
) {}

/**
 * Errors are logged and traced, and a failed query's holds every value it was
 * sent: here, people's events. This keeps only what Postgres says went wrong.
 */
const withoutValues = Effect.mapError(
  ({ cause }: { cause: unknown }) =>
    new CalendarSaveError({ message: String(cause) })
);

type EventValues = Omit<
  typeof calendarEventTable.$inferInsert,
  "calendarId" | "id" | "seriesId"
>;

const ACCESS: Record<string, CalendarAccess> = {
  owner: "owner",
  reader: "reader",
  writer: "writer",
};

const EVENT_TYPES: Record<string, CalendarEventType> = {
  birthday: "birthday",
  focusTime: "focus_time",
  outOfOffice: "out_of_office",
  workingLocation: "working_location",
};

const REPLIES: Record<string, EventGuest["reply"]> = {
  accepted: "accepted",
  declined: "declined",
  tentative: "tentative",
};

const toReminders = (
  reminders: Calendar["defaultReminders"] = []
): EventReminder[] =>
  reminders.map(({ method, minutes }) => ({
    method: method === "email" ? "email" : "popup",
    minutes,
  }));

function toCalendarValues(calendar: Calendar) {
  return {
    access: ACCESS[calendar.accessRole ?? ""] ?? "free_busy",
    color: calendar.backgroundColor ?? null,
    defaultReminders: toReminders(calendar.defaultReminders),
    externalId: calendar.id,
    isPrimary: calendar.primary ?? false,
    name: calendar.summaryOverride ?? calendar.summary,
  };
}

/** One of the two is set: a date for an all-day event, a time for any other. */
const readTime = (time: Event["start"] | undefined) => ({
  at: time?.dateTime ? Temporal.Instant.from(time.dateTime) : null,
  date: time?.date ? Temporal.PlainDate.from(time.date) : null,
});

type GoogleGuest = NonNullable<Event["attendees"]>[number];

const toGuest = (guest: GoogleGuest): EventGuest => ({
  comment: guest.comment,
  email: guest.email ?? null,
  extraGuests: guest.additionalGuests,
  name: guest.displayName ?? null,
  optional: guest.optional,
  organizer: guest.organizer,
  reply: REPLIES[guest.responseStatus ?? ""] ?? "needs_action",
  resource: guest.resource,
  self: guest.self,
});

const toOrganizer = (organizer: NonNullable<Event["organizer"]>) => ({
  email: organizer.email ?? null,
  name: organizer.displayName ?? null,
  self: organizer.self ?? false,
});

const toEventType = (event: Event): CalendarEventType =>
  isGoogleEventFromGmail(event)
    ? "from_gmail"
    : (EVENT_TYPES[event.eventType ?? ""] ?? "default");

const isGone = ({ status }: EventChange) => status === "cancelled";

function toEventValues(
  event: EventChange,
  palette: Colors["event"]
): EventValues {
  if (event.status === "cancelled") {
    return {
      externalId: event.id,
      guests: [],
      locked: false,
      skipped: true,
      type: "default",
    };
  }
  const start = readTime(event.start);
  const end = readTime(event.end);
  const meeting = extractMeetingLink({ conferenceData: event.conferenceData });
  return {
    color: palette?.[event.colorId ?? ""]?.background,
    description: event.description,
    endAt: end.at,
    endDate: end.date,
    externalId: event.id,
    guests: (event.attendees ?? []).map(toGuest),
    location: event.location,
    locked: event.locked ?? false,
    meetingUrl: meeting?.url,
    organizer: event.organizer && toOrganizer(event.organizer),
    recurrence: event.recurrence,
    reminders:
      event.reminders?.useDefault === false
        ? toReminders(event.reminders.overrides)
        : null,
    skipped: false,
    startAt: start.at,
    startDate: start.date,
    timeZone: event.start.timeZone,
    title: event.summary,
    type: toEventType(event),
    version: event.etag,
  };
}

/** One array parameter: there can be more IDs than a statement takes. */
const idsOf = (events: EventChange[]) => sql.param(events.map(({ id }) => id));

/** All but the columns that say which event a row is. */
const {
  calendarId: _calendarId,
  externalId: _externalId,
  id: _id,
  ...contentColumns
} = getColumns(calendarEventTable);

/** Stores each event in the row it already has, or in a new one. */
const upsertEvents = (
  tx: Transaction,
  calendarId: string,
  events: (EventValues & { seriesId?: string })[]
) =>
  Effect.forEach(
    Arr.chunksOf(events, ROWS_PER_STATEMENT),
    (rows) =>
      tx
        .insert(calendarEventTable)
        .values(rows.map((row) => ({ ...row, calendarId, id: uuidv7() })))
        .onConflictDoUpdate({
          set: Object.fromEntries(
            Object.entries(contentColumns).map(([key, { name }]) => [
              key,
              sql`excluded.${sql.identifier(name)}`,
            ])
          ),
          target: [
            calendarEventTable.calendarId,
            calendarEventTable.externalId,
          ],
        }),
    { discard: true }
  );

type EventChanges = Effect.Success<
  ReturnType<GoogleCalendarService["listEventChanges"]>
>;

const saveEvents = Effect.fnUntraced(function* (
  tx: Transaction,
  calendarId: string,
  { events, everything }: EventChanges,
  palette: Colors["event"]
) {
  const onCalendar = (where: SQL) =>
    and(eq(calendarEventTable.calendarId, calendarId), where);

  const whole = events.filter((event) => !event.recurringEventId);
  const days = events.filter((event) => event.recurringEventId);

  // A deleted series takes its days along.
  yield* tx
    .delete(calendarEventTable)
    .where(
      onCalendar(
        everything
          ? sql`${calendarEventTable.externalId} <> all(${idsOf(events)})`
          : sql`${calendarEventTable.externalId} = any(${idsOf(whole.filter(isGone))})`
      )
    );
  yield* upsertEvents(
    tx,
    calendarId,
    whole
      .filter((event) => !isGone(event))
      .map((event) => toEventValues(event, palette))
  );

  const series = yield* tx
    .select({
      externalId: calendarEventTable.externalId,
      id: calendarEventTable.id,
    })
    .from(calendarEventTable)
    .where(
      onCalendar(
        sql`${calendarEventTable.externalId} = any(${sql.param(days.map((day) => day.recurringEventId))})`
      )
    );
  const seriesIds = new Map(series.map((row) => [row.externalId, row.id]));
  // Someone invited to one day of a series can't see the series. That day is
  // an event of its own here, and is gone once they're off it.
  const isGoneAlone = (day: EventChange) =>
    isGone(day) && !seriesIds.has(day.recurringEventId ?? "");
  yield* tx
    .delete(calendarEventTable)
    .where(
      onCalendar(
        sql`${calendarEventTable.externalId} = any(${idsOf(days.filter(isGoneAlone))})`
      )
    );
  yield* upsertEvents(
    tx,
    calendarId,
    days
      .filter((day) => !isGoneAlone(day))
      .map((day) => {
        const seriesId = seriesIds.get(day.recurringEventId ?? "");
        const original = readTime(day.originalStartTime);
        return {
          ...toEventValues(day, palette),
          ...(seriesId && {
            originalDate: original.date,
            originalStartAt: original.at,
            seriesId,
          }),
        };
      })
  );
});

/** A linked Google account, ready to read from. */
interface Source {
  google: GoogleCalendarService;
  palette: Colors["event"];
}

/**
 * Stores what changed on a calendar since its last sync. The events and the
 * cursor are saved together, and only over the cursor that Google was asked
 * with: of two syncs that overlap, the second to finish goes again from where
 * the first left off.
 */
const syncCalendar = ({ google, palette }: Source, calendarId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const [calendar] = yield* db
      .select({
        cursor: calendarTable.syncCursor,
        externalId: calendarTable.externalId,
      })
      .from(calendarTable)
      .where(eq(calendarTable.id, calendarId))
      .pipe(Effect.orDie);
    // Unlinked, or removed at Google, since the sync began.
    if (!calendar) {
      return true;
    }
    const changes = yield* google.listEventChanges(
      calendar.externalId,
      calendar.cursor
    );
    yield* Effect.annotateCurrentSpan({
      events: changes.events.length,
      everything: changes.everything,
    });
    return yield* db
      .transaction((tx) =>
        Effect.gen(function* () {
          const saved = yield* tx
            .update(calendarTable)
            .set({ syncCursor: changes.cursor })
            .where(
              and(
                eq(calendarTable.id, calendarId),
                sql`${calendarTable.syncCursor} is not distinct from ${calendar.cursor}`
              )
            )
            .returning({ id: calendarTable.id });
          if (saved.length === 0) {
            return false;
          }
          yield* saveEvents(tx, calendarId, changes, palette);
          return true;
        })
      )
      .pipe(withoutValues);
  }).pipe(
    Effect.repeat({ until: (done) => done }),
    Effect.withSpan("GoogleCalendarSync.syncCalendar", {
      attributes: { calendarId },
    })
  );

interface Connection {
  connectionId: string;
  link: LinkedAccount;
}

const findConnections = Effect.fnUntraced(function* (where: SQL) {
  const db = yield* Database;
  const rows = yield* db
    .select({
      accountId: account.accountId,
      connectionId: connectionTable.id,
      id: account.id,
      userId: account.userId,
    })
    .from(connectionTable)
    .innerJoin(account, eq(connectionTable.accountId, account.id))
    .where(
      and(
        eq(connectionTable.pluginId, GOOGLE_PLUGIN),
        eq(connectionTable.status, "active"),
        where
      )
    )
    .pipe(Effect.orDie);
  return rows.map(({ connectionId, ...row }): Connection => ({
    connectionId,
    link: { ...row, providerId: "google" },
  }));
});

const openSource = Effect.fnUntraced(function* (link: LinkedAccount) {
  const google = makeGoogleCalendarService(yield* getLinkedAccessToken(link));
  const cache = yield* GoogleCalendarCacheService;
  const colors = yield* google.listColors().pipe(cache.colors(link));
  return { google, palette: colors.event } satisfies Source;
});

/** Brings an account's calendars, and then the events on each, up to date. */
const syncConnection = Effect.fn("GoogleCalendarSync.syncConnection")(
  function* ({ connectionId, link }: Connection) {
    yield* Effect.annotateCurrentSpan({ connectionId });
    const source = yield* openSource(link);
    const listed = (yield* source.google.listCalendars()).map(toCalendarValues);

    const db = yield* Database;
    const calendars = yield* db
      .transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.delete(calendarTable).where(
            and(
              eq(calendarTable.connectionId, connectionId),
              notInArray(
                calendarTable.externalId,
                listed.map(({ externalId }) => externalId)
              )
            )
          );
          return yield* tx
            .insert(calendarTable)
            .values(
              listed.map((values) => ({
                ...values,
                connectionId,
                id: uuidv7(),
              }))
            )
            .onConflictDoUpdate({
              set: {
                access: sql`excluded.access`,
                color: sql`excluded.color`,
                defaultReminders: sql`excluded.default_reminders`,
                isPrimary: sql`excluded.is_primary`,
                name: sql`excluded.name`,
              },
              target: [calendarTable.connectionId, calendarTable.externalId],
            })
            .returning({ id: calendarTable.id });
        })
      )
      .pipe(withoutValues);

    // One calendar that fails must not stop the others.
    yield* Effect.forEach(
      calendars,
      ({ id }) =>
        syncCalendar(source, id).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("GOOGLE_CALENDAR_SYNC_FAILED", {
              calendarId: id,
              cause,
            })
          )
        ),
      { concurrency: CALENDARS_AT_ONCE, discard: true }
    );
  }
);

const syncConnections = Effect.fnUntraced(function* (where: SQL) {
  const connections = yield* findConnections(where);
  yield* Effect.forEach(
    connections,
    (connection) =>
      syncConnection(connection).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("GOOGLE_ACCOUNT_SYNC_FAILED", {
            cause,
            connectionId: connection.connectionId,
          })
        )
      ),
    { discard: true }
  );
});

/** When a client connects: catches up on what no webhook reported. */
export const syncRecentCalendars = Effect.fn(
  "GoogleCalendarSync.syncRecentCalendars"
)(function* (userId: string) {
  yield* Effect.annotateCurrentSpan({ userId });
  const claimed = yield* claimRecentSync(userId, GOOGLE_PLUGIN);
  yield* syncConnections(inArray(connectionTable.id, claimed));
});

/** After a webhook for an account's list of calendars. */
export const syncAccountCalendars = (accountId: string) =>
  syncConnections(eq(account.id, accountId));

/**
 * After a webhook for the events of one calendar. One that isn't stored yet
 * waits for its account to sync.
 */
export const syncCalendarEvents = Effect.fnUntraced(function* (
  accountId: string,
  externalId: string
) {
  const db = yield* Database;
  const [connection] = yield* findConnections(eq(account.id, accountId));
  if (!connection) {
    return;
  }
  const [calendar] = yield* db
    .select({ id: calendarTable.id })
    .from(calendarTable)
    .where(
      and(
        eq(calendarTable.connectionId, connection.connectionId),
        eq(calendarTable.externalId, externalId)
      )
    )
    .pipe(Effect.orDie);
  if (calendar) {
    yield* syncCalendar(yield* openSource(connection.link), calendar.id);
  }
});
