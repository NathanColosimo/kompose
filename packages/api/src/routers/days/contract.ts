import { activitySelectSchemas } from "@kompose/db/schema/activity";
import { dayMetricSelectSchema } from "@kompose/db/schema/day-metric";
import { devicePluginIdSchema, pluginIdSchema } from "@kompose/plugins";
import { oc } from "@orpc/contract";
import z from "zod";

const MAX_RANGE_DAYS = 62;
/** A year of days, so a phone sends its history in a few requests. */
const MAX_WRITE_RANGE_DAYS = 366;
const MS_PER_DAY = 86_400_000;

const plainDateSchema = z.iso.date();

/** A range of 1 to `maxDays` days, both ends included. */
const dayRange = (maxDays: number) =>
  z.object({ endDate: plainDateSchema, startDate: plainDateSchema }).refine(
    ({ endDate, startDate }) => {
      const days = (Date.parse(endDate) - Date.parse(startDate)) / MS_PER_DAY;
      return days >= 0 && days < maxDays;
    },
    { error: `The range must be 1 to ${maxDays} days` }
  );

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
  list: oc.input(dayRange(MAX_RANGE_DAYS)).output(dayDataSchema),
  /**
   * A plugin the phone feeds sends a range of days. `metrics` takes the place
   * of every number the plugin stored for those days, so a number that is no
   * longer sent is deleted.
   */
  write: oc
    .input(
      dayRange(MAX_WRITE_RANGE_DAYS)
        .safeExtend({
          metrics: z.array(dayMetricSelectSchema.omit({ connectionId: true })),
          pluginId: devicePluginIdSchema,
        })
        .refine(
          ({ endDate, metrics, startDate }) =>
            metrics.every(({ date }) => date >= startDate && date <= endDate),
          { error: "Every metric's date must be inside the range" }
        )
    )
    .output(z.null()),
};

export type Activity = z.infer<typeof activitySchema>;
export type DayData = z.infer<typeof dayDataSchema>;
