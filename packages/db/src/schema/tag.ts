import { sql } from "drizzle-orm";
import {
  index,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  createInsertSchema,
  createSelectSchema,
  createUpdateSchema,
} from "drizzle-orm/zod";
import { Temporal } from "temporal-polyfill";
import type { infer as ZodInfer } from "zod";
import { user } from "./auth";
import { taskTable } from "./task";
import { instant, instantSchema } from "./temporal";

export const tagTable = pgTable(
  "tag",
  {
    /** Palette key from the tag contract; null draws the tag's tasks plain. */
    color: text("color"),
    createdAt: instant("created_at").notNull().default(sql`now()`),
    /** Lucide icon name for the tag */
    icon: text("icon").notNull(),
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    updatedAt: instant("updated_at")
      .notNull()
      .default(sql`now()`)
      .$onUpdate(() => Temporal.Now.instant()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("tag_user_name_unique").on(table.userId, table.name),
    index("tag_user_idx").on(table.userId),
  ]
);

export const taskTagTable = pgTable(
  "task_tag",
  {
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tagTable.id, { onDelete: "cascade" }),
    taskId: uuid("task_id")
      .notNull()
      .references(() => taskTable.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.taskId, table.tagId] }),
    index("task_tag_task_id_idx").on(table.taskId),
    index("task_tag_tag_id_idx").on(table.tagId),
  ]
);

const temporalColumns = {
  createdAt: () => instantSchema,
  updatedAt: () => instantSchema,
};

export const tagSelectSchema = createSelectSchema(tagTable, temporalColumns);
// Drizzle types an overridden column as required on an insert, though both
// of these have a default.
export const tagInsertSchema = createInsertSchema(tagTable, {
  createdAt: instantSchema.optional(),
  updatedAt: instantSchema.optional(),
}).omit({ id: true });
export const tagUpdateSchema = createUpdateSchema(tagTable, temporalColumns);

export type TagSelect = ZodInfer<typeof tagSelectSchema>;
export type TagInsert = ZodInfer<typeof tagInsertSchema>;
export type TagUpdate = ZodInfer<typeof tagUpdateSchema>;

export type TagInsertRow = typeof tagTable.$inferInsert;
export type TaskTagInsert = typeof taskTagTable.$inferInsert;
