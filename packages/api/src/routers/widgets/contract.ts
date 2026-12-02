import { oc } from "@orpc/contract";
import { Temporal } from "temporal-polyfill";
import z from "zod";
import { TODAY_SECTION_ORDER } from "../task/presentation";

/**
 * What the iOS Home Screen widgets show. The widget is Swift and can't run
 * the apps' rules, so every value is ready to draw, and the output is plain
 * JSON. See documents/widgets.md.
 */

/** Today and the six days after it. */
export const SNAPSHOT_DAYS = 7;

const timeZoneSchema = z.string().refine(
  (timeZone) => {
    try {
      Temporal.Now.zonedDateTimeISO(timeZone);
      return true;
    } catch {
      return false;
    }
  },
  { error: "Unknown time zone" }
);

/** A moment, in UTC to the second: "2026-12-02T18:04:11Z". */
const instantSchema = z.iso.datetime();
/** A hex color, or null when the item has none. */
const colorSchema = z.string().nullable();

const eventBlockSchema = z.object({
  color: colorSchema,
  end: instantSchema,
  /** Account, calendar and event ID, so two accounts' copies stay apart. */
  id: z.string(),
  kind: z.literal("event"),
  location: z.string().nullable(),
  meeting: z.object({ label: z.string(), url: z.string() }).nullable(),
  start: instantSchema,
  title: z.string(),
});

const taskBlockSchema = z.object({
  color: colorSchema,
  done: z.boolean(),
  end: instantSchema,
  /** The task's ID. */
  id: z.string(),
  kind: z.literal("task"),
  start: instantSchema,
  title: z.string(),
});

const daySchema = z.object({
  /**
   * The all-day events on this day, then the tasks with this date and no
   * time, the done ones last: the calendar's all-day row.
   */
  allDay: z.array(
    z.discriminatedUnion("kind", [
      z.object({
        color: colorSchema,
        id: z.string(),
        kind: z.literal("event"),
        title: z.string(),
      }),
      z.object({
        color: colorSchema,
        done: z.boolean(),
        /** The task's ID. */
        id: z.string(),
        kind: z.literal("task"),
        title: z.string(),
      }),
    ])
  ),
  /**
   * The timed events and scheduled tasks that touch this day, by start then
   * end. One that crosses midnight is in both days, with its real times.
   */
  blocks: z.array(
    z.discriminatedUnion("kind", [eventBlockSchema, taskBlockSchema])
  ),
  /** "YYYY-MM-DD" in the snapshot's time zone. */
  date: z.iso.date(),
  /** Unfinished tasks that start this day, with or without a time. */
  openTaskCount: z.int(),
});

const taskSchema = z.object({
  color: colorSchema,
  durationMinutes: z.int(),
  id: z.string(),
  section: z.enum(TODAY_SECTION_ORDER),
  /** Null unless the task has a date and a time. */
  start: instantSchema.nullable(),
  title: z.string(),
});

const snapshotSchema = z.object({
  /** Today first. */
  days: z.array(daySchema).length(SNAPSHOT_DAYS),
  generatedAt: instantSchema,
  /** The tags, in the apps' order, for "add to tag" buttons. */
  tags: z.array(
    z.object({ color: colorSchema, id: z.string(), name: z.string() })
  ),
  /** Today's list, in the order the Tasks tab shows it. */
  tasks: z.array(taskSchema),
  timeZone: z.string(),
});

export const widgetsContract = {
  snapshot: oc
    .input(
      z.object({
        /**
         * The calendars the app shows. Null is every calendar of every linked
         * Google account, the app's default before a choice is saved.
         */
        calendars: z
          .array(z.object({ accountId: z.string(), calendarId: z.string() }))
          .nullable(),
        /** The phone's IANA zone. Days and "today" are in it. */
        timeZone: timeZoneSchema,
      })
    )
    .output(snapshotSchema),
};

export type WidgetSnapshot = z.infer<typeof snapshotSchema>;
