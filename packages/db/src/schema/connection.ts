import { pluginIds } from "@kompose/plugins";
import { isNull } from "drizzle-orm";
import {
  date,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createSelectSchema } from "drizzle-orm/zod";
import { account, user } from "./auth";

/** `needs-reauth`: the provider rejected our refresh token; Settings shows Reconnect. */
export const connectionStatusEnum = pgEnum("connection_status", [
  "active",
  "needs-reauth",
]);

/**
 * A user's connection to a plugin (see documents/plugins.md). An OAuth plugin
 * has one per linked Better Auth account; the account holds the tokens. A
 * plugin the phone feeds, or one that signs in with a password, has one per
 * user and no account.
 */
export const connectionTable = pgTable(
  "connection",
  {
    accountId: text("account_id")
      .unique()
      .references(() => account.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { mode: "string" })
      .notNull()
      .defaultNow(),
    /**
     * What a plugin that signs in with a password signs in with, encrypted
     * with Better Auth's key. Null for every other plugin. Never sent to a
     * client. See documents/plugins.md.
     */
    credential: text("credential"),
    /**
     * `email`, `image` and `name` are the provider account's profile, copied
     * here so listing connections asks no provider. See documents/plugins.md.
     */
    email: text("email"),
    id: uuid("id").primaryKey(),
    image: text("image"),
    name: text("name"),
    /** Text, not a Postgres enum, so a new plugin needs no migration. */
    pluginId: text("plugin_id", { enum: pluginIds }).notNull(),
    /** When the profile was last written; null until it is first fetched. */
    profileUpdatedAt: timestamp("profile_updated_at", { mode: "string" }),
    status: connectionStatusEnum("status").notNull().default("active"),
    /**
     * When the plugin last fetched the connection's recent data, for a plugin
     * that stores data (see "Data tables" in documents/plugins.md).
     */
    syncedAt: timestamp("synced_at", { mode: "string" }),
    /** The day the stored history starts; null before the first sync. */
    syncedFrom: date("synced_from", { mode: "string" }),
    updatedAt: timestamp("updated_at", { mode: "string" })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date().toISOString()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("connection_user_idx").on(table.userId),
    uniqueIndex("connection_device_unique")
      .on(table.userId, table.pluginId)
      .where(isNull(table.accountId)),
  ]
);

export const connectionSelectSchema = createSelectSchema(connectionTable);
