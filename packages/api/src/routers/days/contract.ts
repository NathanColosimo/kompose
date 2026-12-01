import { activitySelectSchemas } from "@kompose/db/schema/activity";
import { dayMetricSelectSchema } from "@kompose/db/schema/day-metric";
import { devicePluginIdSchema, pluginIdSchema } from "@kompose/plugins";
import { oc } from "@orpc/contract";
import z from "zod";

const MAX_RANGE_DAYS = 62;
const MS_PER_DAY = 86_400_000;

const plainDateSchema = z.iso.date();

/** The apps get the plugin that recorded a row in place of its connection. */
const fromPlugin = { pluginId: pluginIdSchema };
const activityFields = {
  ...fromPlugin,
  endAt: z.iso.datetime(),
  startAt: z.iso.datetime(),
};
const activityOnlyOnServer = { connectionId: true, externalId: true } as const;

const activitySchema = z.discriminatedUnion("kind", [
  activitySelectSchemas.sleep.omit(activityOnlyOnServer).extend(activityFields),
  activitySelectSchemas.workout
    .omit(activityOnlyOnServer)
    .extend(activityFields),
]);

const dayMetricSchema = dayMetricSelectSchema
  .omit({ connectionId: true })
  .extend(fromPlugin);

const dayDataSchema = z.object({
  activities: z.array(activitySchema),
  metrics: z.array(dayMetricSchema),
});

export const daysContract = {
  /**
   * What the user's plugins recorded about a range of days: the numbers of
   * each day, and the activities that count toward those days.
   */
  list: oc
    .input(
      z.object({ endDate: plainDateSchema, startDate: plainDateSchema }).refine(
        ({ endDate, startDate }) => {
          const days =
            (Date.parse(endDate) - Date.parse(startDate)) / MS_PER_DAY;
          return days >= 0 && days < MAX_RANGE_DAYS;
        },
        { error: `The range must be 1 to ${MAX_RANGE_DAYS} days` }
      )
    )
    .output(dayDataSchema),
  /**
   * A plugin the phone feeds sends a range of days, of any length: its whole
   * history goes in one request, so it is stored in full or not at all. For
   * each metric in `metrics`, its numbers take the place of what the plugin
   * stored for those days, so a day's number that is no longer sent is
   * deleted. A metric that isn't in `metrics` at all is left alone.
   */
  write: oc
    .input(
      z
        .object({
          endDate: plainDateSchema,
          metrics: z.array(dayMetricSelectSchema.omit({ connectionId: true })),
          pluginId: devicePluginIdSchema,
          startDate: plainDateSchema,
        })
        .refine(
          ({ endDate, metrics, startDate }) =>
            startDate <= endDate &&
            metrics.every(({ date }) => date >= startDate && date <= endDate),
          {
            error:
              "The range can't end before it starts, and every metric's date must be inside it",
          }
        )
    )
    .output(z.null()),
};

export type Activity = z.infer<typeof activitySchema>;
export type DayData = z.infer<typeof dayDataSchema>;
