import { activitySelectSchemas } from "@kompose/db/schema/activity";
import {
  dayMetricSelectSchema,
  nutritionIntake,
  priorityMetrics,
} from "@kompose/db/schema/day-metric";
import { devicePluginIdSchema, pluginIdSchema } from "@kompose/plugins";
import { oc } from "@orpc/contract";
import { Temporal } from "temporal-polyfill";
import z from "zod";
import { plainDateCodec } from "../../lib/temporal-codecs";

const MAX_RANGE_DAYS = 62;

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

const sourcePrioritySchema = z.object({
  metric: z.enum(priorityMetrics),
  partialIntake: z
    .partialRecord(pluginIdSchema, z.array(z.enum(nutritionIntake)))
    .optional(),
  sources: z.array(pluginIdSchema),
});
export type SourcePriority = z.infer<typeof sourcePrioritySchema>;

const unique = (items: string[]) => new Set(items).size === items.length;

export const daysContract = {
  /**
   * What the user's plugins recorded about a range of days: the numbers of
   * each day, and the activities that count toward those days.
   */
  list: oc
    .input(
      z.object({ endDate: plainDateCodec, startDate: plainDateCodec }).refine(
        ({ endDate, startDate }) => {
          const { days } = startDate.until(endDate);
          return days >= 0 && days < MAX_RANGE_DAYS;
        },
        { error: `The range must be 1 to ${MAX_RANGE_DAYS} days` }
      )
    )
    .output(dayDataSchema),
  /** The connected sources that have reported each contested metric, in order. */
  sourcePriorities: oc
    .input(z.object({}).optional())
    .output(z.array(sourcePrioritySchema)),
  /** Apply one order to the selected metrics. Null restores the plugin order. */
  setSourcePriority: oc
    .errors({ BAD_REQUEST: {} })
    .input(
      z.object({
        metrics: z
          .array(sourcePrioritySchema.shape.metric)
          .min(1)
          .refine(unique),
        sources: z.array(pluginIdSchema).min(2).refine(unique).nullable(),
      })
    )
    .output(z.null()),
  /**
   * A plugin the phone feeds sends a range of days, of any length: its whole
   * history goes in one request, so it is stored in full or not at all. For
   * each metric in `metrics`, its numbers take the place of what the plugin
   * stored for those days, so a day's number that is no longer sent is
   * deleted. A metric that isn't in `metrics` at all is left alone.
   */
  write: oc
    .errors({ NOT_FOUND: {} })
    .input(
      z
        .object({
          endDate: plainDateCodec,
          metrics: z.array(
            dayMetricSelectSchema
              .omit({ connectionId: true })
              .extend({ date: plainDateCodec })
          ),
          pluginId: devicePluginIdSchema,
          startDate: plainDateCodec,
        })
        .refine(
          ({ endDate, metrics, startDate }) =>
            Temporal.PlainDate.compare(startDate, endDate) <= 0 &&
            metrics.every(
              ({ date }) =>
                Temporal.PlainDate.compare(date, startDate) >= 0 &&
                Temporal.PlainDate.compare(date, endDate) <= 0
            ),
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
