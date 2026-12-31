import { pluginIds } from "@kompose/plugins";
import { isNull } from "drizzle-orm";
import {
  index,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createSelectSchema } from "drizzle-orm/zod";
import { account, user } from "./auth";
import {
  createdAtColumn,
  instant,
  instantSchema,
  plainDate,
  plainDateSchema,
  updatedAtColumn,
} from "./temporal";

/** `needs-reauth` means the user must reconnect the plugin in Settings. */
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
    createdAt: createdAtColumn(),
    /**
     * What a plugin that signs in with a password signs in with, encrypted
     * with Better Auth's key. Null for every other plugin. Never sent to a
     * client. See documents/plugins.md.
     */
    credential: text("credential"),
    /**
     * Once we store an OAuth account's email, image and name, listing
     * connections can return them without waiting for a profile refresh.
     * Password plugins store the email the user entered instead.
     */
    email: text("email"),
    id: uuid("id").primaryKey(),
    image: text("image"),
    name: text("name"),
    /** Text, not a Postgres enum, so a new plugin needs no migration. */
    pluginId: text("plugin_id", { enum: pluginIds }).notNull(),
    /** When the profile was last written; null until it is first fetched. */
    profileUpdatedAt: instant("profile_updated_at"),
    status: connectionStatusEnum("status").notNull().default("active"),
    /**
     * The server records this when it claims a sync of recent days, even
     * if the fetch fails. For phone uploads, this is the last write time.
     */
    syncedAt: instant("synced_at"),
    /**
     * First day of continuous history fetched by the server. Null until
     * the first backfill. Phone uploads never set it.
     */
    syncedFrom: plainDate("synced_from"),
    updatedAt: updatedAtColumn(),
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

export const connectionSelectSchema = createSelectSchema(connectionTable, {
  createdAt: () => instantSchema,
  profileUpdatedAt: () => instantSchema,
  syncedAt: () => instantSchema,
  syncedFrom: () => plainDateSchema,
  updatedAt: () => instantSchema,
});
