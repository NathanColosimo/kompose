import { sql } from "drizzle-orm";
import {
  index,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-orm/zod";
import { Temporal } from "temporal-polyfill";
import z from "zod";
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

export const tagSelectSchema = createSelectSchema(tagTable, {
  createdAt: () => instantSchema,
  updatedAt: () => instantSchema,
});
// Drizzle types an overridden column as required on an insert, though the
// times have a default. A client can choose the ID, to use it at once.
export const tagInsertSchema = createInsertSchema(tagTable, {
  createdAt: instantSchema.optional(),
  id: z.uuidv7().optional(),
  updatedAt: instantSchema.optional(),
});

export type TagSelect = z.infer<typeof tagSelectSchema>;
export type TagInsert = z.infer<typeof tagInsertSchema>;

export type TagInsertRow = typeof tagTable.$inferInsert;
export type TagUpdate = Partial<TagInsertRow>;
export type TaskTagInsert = typeof taskTagTable.$inferInsert;
