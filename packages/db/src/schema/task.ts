import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import {
  createInsertSchema,
  createSelectSchema,
  createUpdateSchema,
} from "drizzle-orm/zod";
import { z } from "zod";
import { user } from "./auth";
import type { LinkMeta } from "./link";
import { linkMetaSchema } from "./link";
import {
  createdAtColumn,
  instant,
  instantSchema,
  plainDate,
  plainDateSchema,
  plainTime,
  plainTimeSchema,
  updatedAtColumn,
} from "./temporal";

const interval = z.number().int().positive().default(1);

const dailyRecurrence = z.object({
  freq: z.literal("DAILY"),
  interval,
});

const weeklyRecurrence = z.object({
  byDay: z.array(z.enum(["MO", "TU", "WE", "TH", "FR", "SA", "SU"])).min(1),
  freq: z.literal("WEEKLY"),
  interval,
});

const monthlyRecurrence = z.object({
  byMonthDay: z.number().int().min(1).max(31),
  freq: z.literal("MONTHLY"),
  interval,
});

const yearlyRecurrence = z.object({
  freq: z.literal("YEARLY"),
  interval,
});

const baseRecurrence = z.discriminatedUnion("freq", [
  dailyRecurrence,
  weeklyRecurrence,
  monthlyRecurrence,
  yearlyRecurrence,
]);

const recurrenceEndOptions = z.object({
  count: z.number().int().positive().max(1000).optional(), // End after N occurrences
  until: z.string().optional(), // ISO date string "2025-12-31"
});

export const taskRecurrenceSchema = z.intersection(
  baseRecurrence,
  recurrenceEndOptions
);

export type TaskRecurrence = z.infer<typeof taskRecurrenceSchema>;

export const checklistSchema = z
  .array(
    z.object({ done: z.boolean(), text: z.string().trim().min(1).max(10_000) })
  )
  .max(500);

export type ChecklistItem = z.infer<typeof checklistSchema>[number];

export const taskStatusEnum = pgEnum("task_status", [
  "todo",
  "in_progress",
  "done",
]);

export const taskTable = pgTable(
  "task",
  {
    /**
     * In the user's order; a write replaces the whole list. Not a table: each
     * ticked day of a series is a row here, and would need its own copy of
     * every item.
     */
    checklist: jsonb("checklist")
      .$type<ChecklistItem[]>()
      .notNull()
      .default([]),
    /** When the status last became done; null while not done. */
    completedAt: instant("completed_at"),
    createdAt: createdAtColumn(),
    description: text("description"),
    dueDate: plainDate("due_date"),
    durationMinutes: integer("duration_minutes").notNull().default(30),
    /** The app assigns a UUIDv7 to each new task. */
    id: uuid("id").primaryKey(),
    /** Something was changed on this day of a series alone, so a new pattern keeps it. */
    isException: boolean("is_exception").default(false).notNull(),

    links: jsonb("links").$type<LinkMeta[]>().notNull().default([]),
    /** The day of its series a row stands for, whatever day it was moved to. */
    originalDate: plainDate("original_date"),
    /** One level only; the rules are in documents/state.md ("Subtasks"). */
    parentTaskId: uuid("parent_task_id").references(
      (): AnyPgColumn => taskTable.id,
      { onDelete: "cascade" }
    ),
    /**
     * Only a series' rule has one, and it is never a task itself: see
     * "Repeating tasks" in documents/state.md.
     */
    recurrence: jsonb("recurrence").$type<TaskRecurrence>(),

    /** Shared by a series' rules and changed days; null for a task that doesn't repeat. */
    seriesMasterId: uuid("series_master_id"),
    /** A deleted day of a series. */
    skipped: boolean("skipped").default(false).notNull(),
    /** Local scheduling date; without startTime, the task is unplanned. */
    startDate: plainDate("start_date"),
    /** Local HH:mm:ss, combined with startDate for calendar scheduling. */
    startTime: plainTime("start_time"),
    status: taskStatusEnum("status").default("todo").notNull(),
    /**
     * Where a subtask sits in its parent's list: lowest first, then oldest
     * first. Only `tasks.reorderSubtasks` writes it.
     */
    subtaskPosition: integer("subtask_position").notNull().default(0),
    title: text("title").notNull(),
    updatedAt: updatedAtColumn(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [
    // tasks.list: all of a user's tasks. It lists subtasks under their task, so
    // created_at here doesn't save it the sort.
    index("task_user_created_at_idx").on(
      table.userId,
      table.createdAt.desc().nullsFirst()
    ),
    // An edit to this and following days reads the whole series.
    index("task_series_master_idx").on(table.seriesMasterId),
    // Subtask checks and listing a task's subtasks look them up by parent.
    index("task_parent_task_idx").on(table.parentTaskId),
  ]
);

const temporalColumns = {
  completedAt: () => instantSchema,
  createdAt: () => instantSchema,
  dueDate: () => plainDateSchema,
  originalDate: () => plainDateSchema,
  startDate: () => plainDateSchema,
  startTime: () => plainTimeSchema,
  updatedAt: () => instantSchema,
};

export const taskSelectSchema = createSelectSchema(taskTable, temporalColumns)
  .safeExtend({
    checklist: checklistSchema,
    links: z.array(linkMetaSchema),
    recurrence: taskRecurrenceSchema.nullable(),
  })
  .omit({ skipped: true });

const taskWriteJson = {
  checklist: checklistSchema.optional(),
  links: z.array(linkMetaSchema).optional(),
  // Not in the schema for reads: a repeat stored before this rule can end at a
  // date with a time, and one task it refused would fail the whole list.
  recurrence: baseRecurrence
    .and(
      recurrenceEndOptions.extend({
        until: z.iso
          .date()
          .describe("The last day it can fall on (YYYY-MM-DD).")
          .optional(),
      })
    )
    .nullable()
    .optional(),
};

const seriesColumns = {
  isException: true,
  originalDate: true,
  seriesMasterId: true,
  skipped: true,
} as const;

// Drizzle types an overridden column as required on an insert, though each
// of these can be left out.
export const taskInsertSchema = createInsertSchema(taskTable, {
  completedAt: instantSchema.nullable().optional(),
  createdAt: instantSchema.optional(),
  dueDate: plainDateSchema.nullable().optional(),
  startDate: plainDateSchema.nullable().optional(),
  startTime: plainTimeSchema.nullable().optional(),
  updatedAt: instantSchema.optional(),
})
  .safeExtend(taskWriteJson)
  .omit({ id: true, ...seriesColumns });

export const taskUpdateSchema = createUpdateSchema(taskTable, temporalColumns)
  .safeExtend(taskWriteJson)
  .omit(seriesColumns);

export type TaskSelect = typeof taskTable.$inferSelect;
export type TaskInsert = Omit<typeof taskTable.$inferInsert, "id">;
export type TaskUpdate = z.infer<typeof taskUpdateSchema>;
