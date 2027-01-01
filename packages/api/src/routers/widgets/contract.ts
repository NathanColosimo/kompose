import { oc } from "@orpc/contract";
import { z } from "zod";
import { TODAY_SECTION_ORDER } from "../task/presentation";

/**
 * What the iOS Home Screen widgets show. The widget is Swift and can't run
 * the apps' rules, so every value is ready to draw, and the output is plain
 * JSON. See documents/widgets.md.
 */

/** Today and the six days after it. */
export const SNAPSHOT_DAYS = 7;

/** A moment, in UTC to the second: "2026-12-02T18:04:11Z". */
const instantSchema = z.iso.datetime();
/** A hex color, or null when the item has none. */
const colorSchema = z.string().nullable();

const blockSchema = z.discriminatedUnion("kind", [
  z.object({
    color: colorSchema,
    end: instantSchema,
    /** Account, calendar and event ID, so two accounts' copies stay apart. */
    id: z.string(),
    kind: z.literal("event"),
    location: z.string().nullable(),
    meeting: z.object({ label: z.string(), url: z.string() }).nullable(),
    start: instantSchema,
    title: z.string(),
  }),
  z.object({
    canExtend: z.boolean().optional(),
    color: colorSchema,
    done: z.boolean(),
    end: instantSchema,
    /** The task's ID. */
    id: z.string(),
    kind: z.literal("task"),
    start: instantSchema,
    title: z.string(),
  }),
]);

const snapshotSchema = z.object({
  /**
   * Today's all-day events, then its unfinished tasks with no time: the
   * calendar's all-day row.
   */
  allDay: z.array(
    z.object({
      color: colorSchema,
      kind: z.enum(["event", "task"]),
      title: z.string(),
    })
  ),
  /**
   * The timed events and scheduled tasks that touch the snapshot's days, by
   * start then end.
   */
  blocks: z.array(blockSchema),
  /** Today first. */
  days: z
    .array(
      z.object({
        /** "YYYY-MM-DD" in the snapshot's time zone. */
        date: z.iso.date(),
        /** Unfinished tasks that start this day, with or without a time. */
        openTaskCount: z.int(),
      })
    )
    .length(SNAPSHOT_DAYS),
  /** The tags, in the apps' order, for "add to tag" buttons. */
  tags: z.array(
    z.object({ color: colorSchema, id: z.string(), name: z.string() })
  ),
  /** Today's list, in the order the Tasks tab shows it. */
  tasks: z.array(
    z.object({
      color: colorSchema,
      durationMinutes: z.int(),
      id: z.string(),
      section: z.enum(TODAY_SECTION_ORDER),
      /** Null unless the task has a date and a time. */
      start: instantSchema.nullable(),
      title: z.string(),
    })
  ),
  timeZone: z.string(),
});

export const widgetsContract = {
  snapshot: oc
    .input(
      z.object({
        /**
         * The calendars the app shows. Left out, every calendar of every
         * linked Google account: the app's default before a choice is saved.
         */
        calendars: z
          .array(z.object({ accountId: z.string(), calendarId: z.string() }))
          .optional(),
        /** The phone's IANA zone. Days and "today" are in it. */
        timeZone: z.string(),
      })
    )
    .output(snapshotSchema),
};

export type WidgetSnapshot = z.infer<typeof snapshotSchema>;
