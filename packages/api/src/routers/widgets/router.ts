import { Effect } from "effect";
import { Temporal } from "temporal-polyfill";
import { authed } from "../..";
import { listLinkedAccountIds } from "../../lib/linked-account";
import { listCalendars, listColors, listEvents } from "../google-cal/service";
import { TagService } from "../tag/client";
import { tagSelectSchemaWithIcon } from "../tag/contract";
import { TaskService } from "../task/client";
import { taskSelectCodec } from "../task/contract";
import { buildWidgetSnapshot, snapshotWindow } from "./snapshot";

const os = authed.widgets;

// The widget gives up on the whole snapshot after 15 seconds, and a calendar's
// events are read after its account's calendar list: two reads in a row.
const READ_DEADLINE = "6 seconds";

/**
 * A Google read that fails (an account that needs reconnecting, Google down)
 * or takes too long leaves its calendars out, so the widget still gets the
 * tasks and the other calendars. Cached data is still served for such an
 * account.
 */
const orLeftOut = <A, R>(
  read: Effect.Effect<A, unknown, R>,
  ids: { accountId: string; calendarId?: string }
) =>
  read.pipe(
    Effect.timeout(READ_DEADLINE),
    Effect.map((value) => [value]),
    Effect.catch((error) =>
      Effect.logWarning("WIDGET_SNAPSHOT_READ_FAILED", { ...ids, error }).pipe(
        Effect.as([])
      )
    )
  );

const calendarKey = (accountId: string, calendarId: string) =>
  `${accountId}:${calendarId}`;

/**
 * The calendars to show, each with its account's palette and its events.
 * `requested` entries for an unlinked account or a deleted calendar are
 * skipped; null is every calendar of every linked Google account.
 */
const readSnapshotCalendars = Effect.fn("Widgets.readSnapshotCalendars")(
  function* ({
    now,
    requested,
    userId,
  }: {
    now: Temporal.ZonedDateTime;
    requested: { accountId: string; calendarId: string }[] | null;
    userId: string;
  }) {
    const linked = yield* listLinkedAccountIds({
      providerId: "google",
      userId,
    });
    const wanted = requested && new Set(requested.map((ref) => ref.accountId));
    const accountIds = wanted
      ? linked.filter((accountId) => wanted.has(accountId))
      : linked;

    const accounts = yield* Effect.forEach(
      accountIds,
      (accountId) =>
        Effect.all(
          [
            orLeftOut(listCalendars(userId, { accountId }), { accountId }),
            // Without the palette an event still has its calendar's color.
            orLeftOut(listColors(userId, { accountId }), { accountId }),
          ],
          { concurrency: "unbounded" }
        ).pipe(
          Effect.map(([calendars, [colors = {}]]) =>
            calendars.map((list) => ({ accountId, calendars: list, colors }))
          )
        ),
      { concurrency: "unbounded" }
    );

    const known = new Map(
      accounts
        .flat()
        .flatMap(({ accountId, calendars, colors }) =>
          calendars.map((calendar) => [
            calendarKey(accountId, calendar.id),
            { accountId, calendar, colors },
          ])
        )
    );
    const shown = requested
      ? requested.flatMap(
          ({ accountId, calendarId }) =>
            known.get(calendarKey(accountId, calendarId)) ?? []
        )
      : [...known.values()];

    const params = snapshotWindow(now);
    const read = yield* Effect.forEach(
      shown,
      ({ accountId, calendar, colors }) =>
        orLeftOut(
          listEvents(userId, {
            accountId,
            calendarId: calendar.id,
            params,
          }).pipe(
            Effect.map((events) => ({ accountId, calendar, colors, events }))
          ),
          { accountId, calendarId: calendar.id }
        ),
      { concurrency: "unbounded" }
    );
    return read.flat();
  }
);

export const widgetsRouter = {
  snapshot: os.snapshot.effect(function* ({ context, input }) {
    const userId = context.user.id;
    const now = Temporal.Now.zonedDateTimeISO(input.timeZone);

    const [tasks, tags, calendars] = yield* Effect.all(
      [
        TaskService.use((service) => service.listTasks(userId, {})),
        TagService.use((service) => service.listTags(userId)),
        readSnapshotCalendars({ now, requested: input.calendars, userId }),
      ],
      { concurrency: "unbounded" }
    );

    return buildWidgetSnapshot({
      calendars,
      now,
      tags: tagSelectSchemaWithIcon.array().parse(tags),
      tasks: tasks.map((task) => taskSelectCodec.parse(task)),
    });
  }),
};
