import { activitySelectSchemas } from "@kompose/db/schema/activity";
import { dayMetricSelectSchema } from "@kompose/db/schema/day-metric";
import { pluginIdSchema } from "@kompose/plugins";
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
};

export type Activity = z.infer<typeof activitySchema>;
export type DayData = z.infer<typeof dayDataSchema>;
