import { implement } from "@orpc/server";
import { Effect } from "effect";
import { Temporal } from "temporal-polyfill";
import { requireAuth } from "../..";
import type { Context } from "../../context";
import { listLinkedAccounts } from "../../lib/linked-account";
import { globalRateLimit } from "../../ratelimit";
import { readCalendars, readColors, readEvents } from "../google-cal/client";
import { TagService } from "../tag/client";
import { tagSelectSchemaWithIcon } from "../tag/contract";
import { TaskService } from "../task/client";
import { taskSelectCodec } from "../task/contract";
import { widgetsContract } from "./contract";
import { buildWidgetSnapshot, snapshotWindow } from "./snapshot";

const os = implement(widgetsContract)
  .$context<Context>()
  .use(requireAuth)
  .use(globalRateLimit);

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
    const links = yield* listLinkedAccounts({ providerId: "google", userId });
    const requestedAccounts =
      requested && new Set(requested.map(({ accountId }) => accountId));

    const accounts = yield* Effect.forEach(
      links.filter(
        (link) => !requestedAccounts || requestedAccounts.has(link.accountId)
      ),
      (link) =>
        orLeftOut(
          Effect.all([readCalendars(link), readColors(link)], {
            concurrency: "unbounded",
          }).pipe(
            Effect.map(([calendars, colors]) => ({ calendars, colors, link }))
          ),
          { accountId: link.accountId }
        ),
      { concurrency: "unbounded" }
    );

    const known = new Map(
      accounts
        .flat()
        .flatMap(({ calendars, colors, link }) =>
          calendars.map((calendar) => [
            calendarKey(link.accountId, calendar.id),
            { calendar, colors, link },
          ])
        )
    );
    const shown = requested
      ? requested.flatMap(
          ({ accountId, calendarId }) =>
            known.get(calendarKey(accountId, calendarId)) ?? []
        )
      : [...known.values()];

    const window = snapshotWindow(now);
    const read = yield* Effect.forEach(
      shown,
      ({ calendar, colors, link }) =>
        orLeftOut(
          readEvents(link, { calendarId: calendar.id, ...window }).pipe(
            Effect.map((events) => ({
              accountId: link.accountId,
              calendar,
              colors,
              events,
            }))
          ),
          { accountId: link.accountId, calendarId: calendar.id }
        ),
      { concurrency: "unbounded" }
    );
    return read.flat();
  }
);

export const widgetsRouter = os.router({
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
});
