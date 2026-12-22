import { Effect } from "effect";
import { Temporal } from "temporal-polyfill";
import { authed } from "../..";
import { listLinkedAccountIds } from "../../lib/linked-account";
import { listCalendars, listColors, listEvents } from "../google-cal/service";
import { TagService } from "../tag/client";
import { tagSelectSchemaWithIcon } from "../tag/contract";
import { TaskService } from "../task/client";
import { projectTasks } from "../task/occurrences";
import { SNAPSHOT_DAYS } from "./contract";
import { buildWidgetSnapshot, snapshotWindow } from "./snapshot";

const os = authed.widgets;

/**
 * A Google read that fails (an account that needs reconnecting, Google down)
 * gives `fallback`, so the widget still gets the tasks and the other
 * calendars.
 */
const orElse = <A, R>(
  read: Effect.Effect<A, unknown, R>,
  fallback: A,
  ids: { accountId: string; calendarId?: string }
) =>
  read.pipe(
    Effect.catch((error) =>
      Effect.logWarning("WIDGET_SNAPSHOT_READ_FAILED", { ...ids, error }).pipe(
        Effect.as(fallback)
      )
    )
  );

/**
 * The calendars to show, each with its account's palette and its events.
 * Null is every calendar of every linked Google account. Entries for an
 * unlinked account or a deleted calendar are skipped.
 */
const readSnapshotCalendars = Effect.fn("Widgets.readSnapshotCalendars")(
  function* ({
    now,
    requested,
    userId,
  }: {
    now: Temporal.ZonedDateTime;
    requested?: { accountId: string; calendarId: string }[];
    userId: string;
  }) {
    const linked = yield* listLinkedAccountIds({
      providerId: "google",
      userId,
    });
    const isShown = (accountId: string, calendarId: string) =>
      !requested ||
      requested.some(
        (ref) => ref.accountId === accountId && ref.calendarId === calendarId
      );
    const params = snapshotWindow(now);

    const accounts = yield* Effect.forEach(
      linked.filter(
        (accountId) =>
          !requested || requested.some((ref) => ref.accountId === accountId)
      ),
      (accountId) =>
        Effect.gen(function* () {
          const [calendars, colors] = yield* Effect.all(
            [
              orElse(listCalendars(userId, { accountId }), [], { accountId }),
              // Without the palette an event still has its calendar's color.
              orElse(listColors(userId, { accountId }), {}, { accountId }),
            ],
            { concurrency: "unbounded" }
          );
          return yield* Effect.forEach(
            calendars.filter((calendar) => isShown(accountId, calendar.id)),
            (calendar) =>
              orElse(
                listEvents(userId, {
                  accountId,
                  calendarId: calendar.id,
                  params,
                }).pipe(
                  Effect.map((events) => [
                    { accountId, calendar, colors, events },
                  ])
                ),
                [],
                { accountId, calendarId: calendar.id }
              ),
            { concurrency: "unbounded" }
          );
        }),
      { concurrency: "unbounded" }
    );
    return accounts.flat(2);
  }
);

export const widgetsRouter = {
  snapshot: os.snapshot.effect(function* ({ context, input }) {
    const userId = context.user.id;
    const now = Temporal.Now.zonedDateTimeISO(input.timeZone);

    const [tasks, tags, calendars] = yield* Effect.all(
      [
        TaskService.use((service) => service.snapshot(userId)),
        TagService.use((service) => service.listTags(userId)),
        readSnapshotCalendars({ now, requested: input.calendars, userId }),
      ],
      { concurrency: "unbounded" }
    );

    return buildWidgetSnapshot({
      calendars,
      now,
      tags: tagSelectSchemaWithIcon.array().parse(tags),
      tasks: projectTasks(tasks, [
        {
          from: now.toPlainDate().subtract({ days: 90 }),
          to: now.toPlainDate().add({ days: SNAPSHOT_DAYS }),
          timeZone: now.timeZoneId,
        },
      ]),
    });
  }),
};
