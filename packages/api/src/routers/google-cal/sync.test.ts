import { describe, expect, test } from "bun:test";
import { account } from "@kompose/db/schema/auth";
import { calendarEventTable, calendarTable } from "@kompose/db/schema/calendar";
import { connectionTable } from "@kompose/db/schema/connection";
import type { WebhookSubscriptionConfig } from "@kompose/db/schema/webhook-subscription";
import { asc, eq } from "drizzle-orm";
import { Effect } from "effect";
import { Temporal } from "temporal-polyfill";
import {
  createWatchAccount,
  mockGoogleFetch,
} from "../../webhooks/watch-fixture.test";

interface GoogleEvent {
  [field: string]: unknown;
  id: string;
  status: "cancelled" | "confirmed";
}

/**
 * A Google calendar with the sync rules its docs give: a cursor returns what
 * changed after it, deleted events too, and a first read leaves those out but
 * keeps the deleted days of a series. Two events a page.
 */
class GoogleCalendar {
  readonly changes: GoogleEvent[] = [];
  /** Cursors before this one are refused. */
  oldestCursor = 0;

  save(...events: ({ id: string } & Partial<GoogleEvent>)[]) {
    for (const event of events) {
      this.changes.push({
        etag: `"${this.changes.length}"`,
        status: "confirmed",
        ...event,
      });
    }
  }

  list(query: URLSearchParams) {
    const cursor = query.get("syncToken");
    if (cursor !== null && Number(cursor) < this.oldestCursor) {
      return Response.json({ error: { code: 410 } }, { status: 410 });
    }
    const latest = new Map(
      this.changes.slice(Number(cursor ?? 0)).map((event) => [event.id, event])
    );
    const items = [...latest.values()].filter(
      (event) =>
        cursor !== null ||
        event.status !== "cancelled" ||
        event.recurringEventId
    );
    const from = Number(query.get("pageToken") ?? 0);
    const next = from + 2;
    return Response.json({
      items: items.slice(from, next),
      ...(next < items.length
        ? { nextPageToken: String(next) }
        : { nextSyncToken: String(this.changes.length) }),
    });
  }
}

const EVENTS_PATH = /calendars\/(?<id>[^/]+)\/events$/u;

const at = (time: string) => ({
  dateTime: `${time}:00-05:00`,
  timeZone: "America/New_York",
});
const instant = (time: string) => Temporal.Instant.from(`${time}:00-05:00`);

const dentist = {
  end: at("2027-01-05T15:00"),
  id: "dentist",
  start: at("2027-01-05T14:00"),
  summary: "Dentist",
};
const standup = {
  end: at("2027-01-04T09:45"),
  id: "standup",
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "EXDATE:20270111T143000Z"],
  start: at("2027-01-04T09:30"),
  summary: "Standup",
};
const movedStandup = {
  end: at("2027-01-06T11:15"),
  id: "standup_20270106T143000Z",
  originalStartTime: at("2027-01-06T09:30"),
  recurringEventId: "standup",
  start: at("2027-01-06T11:00"),
  summary: "Standup",
};
const deletedStandup = {
  id: "standup_20270113T143000Z",
  originalStartTime: at("2027-01-13T09:30"),
  recurringEventId: "standup",
  status: "cancelled" as const,
};

async function setup(calendars: Record<string, GoogleCalendar>) {
  const { appRuntime, db, linked, saveWatch } = await createWatchAccount();
  const connectionId = crypto.randomUUID();
  await db.insert(connectionTable).values({
    accountId: linked.id,
    id: connectionId,
    pluginId: "google-calendar",
    userId: linked.userId,
  });
  const google = {
    calendars,
    /** Holds back the answer to a list of events. */
    beforeAnswer: (_calendarId: string) => Promise.resolve(),
  };
  mockGoogleFetch(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/colors")) {
      return Response.json({ event: { "7": { background: "#46d6db" } } });
    }
    if (url.pathname.endsWith("/calendarList")) {
      return Response.json({
        items: Object.keys(google.calendars).map((id) => ({
          accessRole: id === "shared-as-busy" ? "freeBusyReader" : "owner",
          backgroundColor: "#9fe1e7",
          defaultReminders: [{ method: "popup", minutes: 30 }],
          id,
          primary: id === "home",
          summary: id,
        })),
      });
    }
    const calendarId = EVENTS_PATH.exec(url.pathname)?.groups?.id;
    const calendar = calendarId && google.calendars[calendarId];
    if (!calendar) {
      return Response.json({ error: { code: 404 } }, { status: 404 });
    }
    const answer = calendar.list(url.searchParams);
    await google.beforeAnswer(calendarId);
    return answer;
  });

  const { pluginServers } = await import("../../plugin-servers");
  const { handleGoogleNotification } =
    await import("../../webhooks/webhook-service");
  /** Google's webhook for a calendar's events, or for the list of calendars. */
  const makeNotify = async (config: WebhookSubscriptionConfig) => {
    const [watch] = await saveWatch(config, 20 * 86_400_000);
    return () =>
      appRuntime.runPromise(
        handleGoogleNotification({
          channelId: watch?.id ?? "",
          resourceId: config.resourceId,
          resourceState: "exists",
        })
      );
  };
  const rows = () =>
    db
      .select({ calendar: calendarTable.externalId, event: calendarEventTable })
      .from(calendarEventTable)
      .innerJoin(
        calendarTable,
        eq(calendarEventTable.calendarId, calendarTable.id)
      )
      .where(eq(calendarTable.connectionId, connectionId))
      .orderBy(asc(calendarEventTable.externalId));
  return {
    connectionId,
    db,
    google,
    linked,
    connect: () =>
      appRuntime.runPromise(
        pluginServers["google-calendar"].onClientConnect?.(linked.userId) ??
          Effect.void
      ),
    notify: await makeNotify({
      calendarId: "home",
      resourceId: "events",
      type: "google-calendar-events",
    }),
    notifyList: await makeNotify({
      resourceId: "list",
      type: "google-calendar-list",
    }),
    rows,
    titles: async () =>
      (await rows()).map(({ event }) =>
        event.skipped ? `no ${event.externalId}` : event.title
      ),
  };
}

// Run with a migrated scratch DATABASE_URL. Google is a stand-in.
describe.skipIf(!process.env.DATABASE_URL)("Google Calendar sync", () => {
  test("stores an account's calendars and events when a client connects", async () => {
    const home = new GoogleCalendar();
    home.save(
      {
        ...dentist,
        attendees: [
          {
            comment: "Running late",
            displayName: "Sam Rivera",
            email: "sam@example.com",
            organizer: true,
            responseStatus: "accepted",
          },
          {
            email: "me@example.com",
            responseStatus: "needsAction",
            self: true,
          },
        ],
        colorId: "7",
        conferenceData: {
          entryPoints: [
            {
              entryPointType: "video",
              uri: "https://meet.google.com/abc-defg-hij",
            },
          ],
        },
        description: "<b>Bring</b> the card",
        location: "Broad St 12",
        organizer: { displayName: "Sam Rivera", email: "sam@example.com" },
        reminders: {
          overrides: [
            { method: "email", minutes: 1440 },
            { method: "popup", minutes: 10 },
          ],
          useDefault: false,
        },
      },
      {
        end: { date: "2027-01-10" },
        eventType: "outOfOffice",
        id: "lisbon",
        reminders: { useDefault: false },
        start: { date: "2027-01-07" },
        summary: "Lisbon",
      },
      // The days come before their series, on another page.
      movedStandup,
      deletedStandup,
      { ...standup, reminders: { useDefault: true } }
    );
    const { connect, connectionId, db, rows } = await setup({
      home,
      "shared-as-busy": new GoogleCalendar(),
    });
    await connect();

    const [calendar, ...others] = await db
      .select()
      .from(calendarTable)
      .where(eq(calendarTable.connectionId, connectionId));
    expect(others).toEqual([]);
    expect(calendar).toMatchObject({
      access: "owner",
      color: "#9fe1e7",
      defaultReminders: [{ method: "popup", minutes: 30 }],
      externalId: "home",
      isPrimary: true,
      name: "home",
    });

    const stored = (await rows()).map(({ event }) => event);
    const [dentistRow, lisbonRow, standupRow, movedRow, deletedRow] = stored;
    expect(stored).toHaveLength(5);
    expect(dentistRow).toMatchObject({
      color: "#46d6db",
      description: "<b>Bring</b> the card",
      endAt: instant("2027-01-05T15:00"),
      endDate: null,
      guests: [
        {
          comment: "Running late",
          email: "sam@example.com",
          name: "Sam Rivera",
          organizer: true,
          reply: "accepted",
        },
        {
          email: "me@example.com",
          name: null,
          reply: "needs_action",
          self: true,
        },
      ],
      location: "Broad St 12",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      organizer: { email: "sam@example.com", name: "Sam Rivera", self: false },
      reminders: [
        { method: "email", minutes: 1440 },
        { method: "popup", minutes: 10 },
      ],
      startAt: instant("2027-01-05T14:00"),
      startDate: null,
      timeZone: "America/New_York",
      title: "Dentist",
      type: "default",
      version: '"0"',
    });
    expect(lisbonRow).toMatchObject({
      endDate: Temporal.PlainDate.from("2027-01-10"),
      // Turned off for this event, unlike the series below, which has the
      // calendar's.
      reminders: [],
      startAt: null,
      startDate: Temporal.PlainDate.from("2027-01-07"),
      type: "out_of_office",
    });
    expect(standupRow).toMatchObject({
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "EXDATE:20270111T143000Z"],
      reminders: null,
      seriesExternalId: null,
    });
    expect(movedRow).toMatchObject({
      originalStartAt: instant("2027-01-06T09:30"),
      recurrence: null,
      seriesExternalId: "standup",
      skipped: false,
      startAt: instant("2027-01-06T11:00"),
    });
    expect(deletedRow).toMatchObject({
      originalStartAt: instant("2027-01-13T09:30"),
      seriesExternalId: "standup",
      skipped: true,
      startAt: null,
    });
  });

  test("follows what changes at Google, and keeps each event's row", async () => {
    const home = new GoogleCalendar();
    home.save(dentist, standup, movedStandup, deletedStandup);
    const { connect, notify, rows, titles } = await setup({ home });
    await connect();
    const before = await rows();

    home.save(
      { ...dentist, summary: "Dentist, moved" },
      // The deleted day is back, and the moved one is deleted.
      {
        ...deletedStandup,
        ...standup,
        id: deletedStandup.id,
        recurrence: undefined,
        status: "confirmed",
      },
      { ...movedStandup, status: "cancelled" }
    );
    await notify();
    expect(await titles()).toEqual([
      "Dentist, moved",
      "Standup",
      "no standup_20270106T143000Z",
      "Standup",
    ]);
    expect((await rows()).map(({ event }) => event.id)).toEqual(
      before.map(({ event }) => event.id)
    );

    // Google sends only its ID. Its days go with it.
    home.save({ id: "standup", status: "cancelled" });
    await notify();
    expect(await titles()).toEqual(["Dentist, moved"]);
  });

  test("reads a calendar again from the start when Google refuses its cursor", async () => {
    const home = new GoogleCalendar();
    home.save(dentist, standup, movedStandup);
    const { connect, notify, rows, titles } = await setup({ home });
    await connect();
    const before = await rows();

    home.save({ id: "standup", status: "cancelled" });
    home.changes.splice(1, 2);
    home.oldestCursor = Number.POSITIVE_INFINITY;
    await notify();
    expect(await titles()).toEqual(["Dentist"]);
    expect((await rows())[0]?.event.id).toBe(before[0]?.event.id);
  });

  test.each([
    { first: "newer", last: "older" },
    { first: "older", last: "newer" },
  ] as const)(
    "of two syncs that overlap, the newer answer stays when the $last one is saved last",
    async ({ first, last }) => {
      const home = new GoogleCalendar();
      home.save(dentist);
      const { connect, google, notify, titles } = await setup({ home });
      await connect();

      /** Starts a sync whose answer from Google has `summary`, and holds it. */
      const startSync = async (summary: string) => {
        const asked = Promise.withResolvers<void>();
        const answer = Promise.withResolvers<void>();
        google.beforeAnswer = () => {
          google.beforeAnswer = () => Promise.resolve();
          asked.resolve();
          return answer.promise;
        };
        home.save({ ...dentist, summary });
        const done = notify();
        await asked.promise;
        return () => {
          answer.resolve();
          return done;
        };
      };
      const finish = {
        older: await startSync("Second"),
        newer: await startSync("Third"),
      };
      await finish[first]();
      await finish[last]();
      expect(await titles()).toEqual(["Third"]);
    }
  );

  test("one day of a series can come before its series, or without it", async () => {
    const home = new GoogleCalendar();
    home.save(movedStandup);
    const { connect, notify, rows, titles } = await setup({ home });
    await connect();
    const day = {
      externalId: movedStandup.id,
      originalStartAt: instant("2027-01-06T09:30"),
      seriesExternalId: "standup",
      title: "Standup",
    };
    expect((await rows()).map(({ event }) => event)).toMatchObject([day]);

    // The user is invited to the rest of the series. Google may not send the
    // day again.
    home.save(standup);
    await notify();
    expect((await rows()).map(({ event }) => event)).toMatchObject([
      { externalId: "standup", seriesExternalId: null },
      day,
    ]);

    home.save({ id: "standup", status: "cancelled" });
    await notify();
    expect(await titles()).toEqual([]);
  });

  test("a calendar that fails doesn't stop the others, and a removed one goes", async () => {
    const home = new GoogleCalendar();
    home.save(dentist);
    const work = new GoogleCalendar();
    work.save({ ...standup, start: { dateTime: "not a time" } });
    const { connect, connectionId, db, google, linked, notifyList, rows } =
      await setup({ home, work });
    await connect();
    expect((await rows()).map(({ calendar }) => calendar)).toEqual(["home"]);

    // Within ten minutes, another client that connects asks Google nothing.
    work.save(standup);
    await connect();
    expect(await rows()).toHaveLength(1);

    await db
      .update(connectionTable)
      .set({ syncedAt: Temporal.Now.instant().subtract({ minutes: 11 }) })
      .where(eq(connectionTable.id, connectionId));
    await connect();
    expect((await rows()).map(({ calendar }) => calendar)).toEqual([
      "home",
      "work",
    ]);

    google.calendars = { work };
    await notifyList();
    expect((await rows()).map(({ calendar }) => calendar)).toEqual(["work"]);

    await db.delete(account).where(eq(account.id, linked.id));
    expect(
      await db
        .select()
        .from(calendarTable)
        .where(eq(calendarTable.connectionId, connectionId))
    ).toEqual([]);
  });
});
