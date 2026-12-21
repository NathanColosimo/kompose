import { pluginProviders } from "@kompose/plugins";
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { Temporal } from "temporal-polyfill";
import z from "zod";
import { account, user } from "./auth";
import { instant } from "./temporal";

const googleCalendarEventsWebhookConfigBaseSchema = z
  .object({
    calendarId: z.string().min(1),
    type: z.literal("google-calendar-events"),
  })
  .strict();

const googleCalendarListWebhookConfigBaseSchema = z
  .object({
    type: z.literal("google-calendar-list"),
  })
  .strict();

export const webhookSubscriptionConfigBaseSchema = z.discriminatedUnion(
  "type",
  [
    googleCalendarEventsWebhookConfigBaseSchema,
    googleCalendarListWebhookConfigBaseSchema,
  ]
);

export const googleCalendarEventsWebhookConfigSchema =
  googleCalendarEventsWebhookConfigBaseSchema
    .extend({
      resourceId: z.string().min(1),
    })
    .strict();

export const googleCalendarListWebhookConfigSchema =
  googleCalendarListWebhookConfigBaseSchema
    .extend({
      resourceId: z.string().min(1),
    })
    .strict();

export const webhookSubscriptionConfigSchema = z.discriminatedUnion("type", [
  googleCalendarEventsWebhookConfigSchema,
  googleCalendarListWebhookConfigSchema,
]);

export type WebhookSubscriptionConfigBase = z.infer<
  typeof webhookSubscriptionConfigBaseSchema
>;
export type WebhookSubscriptionConfig = z.infer<
  typeof webhookSubscriptionConfigSchema
>;
export type GoogleCalendarEventsWebhookConfig = z.infer<
  typeof googleCalendarEventsWebhookConfigSchema
>;
export type GoogleCalendarListWebhookConfig = z.infer<
  typeof googleCalendarListWebhookConfigSchema
>;

export const webhookSubscriptionTable = pgTable(
  "webhook_subscription",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => account.id, { onDelete: "cascade" }),
    active: boolean("active").notNull().default(true),
    config: jsonb("config").$type<WebhookSubscriptionConfig>().notNull(),
    createdAt: instant("created_at").notNull().default(sql`now()`),
    expiresAt: instant("expires_at"),
    id: uuid("id").notNull().primaryKey(),
    lastNotifiedAt: instant("last_notified_at"),
    provider: text("provider", { enum: pluginProviders }).notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    updatedAt: instant("updated_at")
      .notNull()
      .default(sql`now()`)
      .$onUpdate(() => Temporal.Now.instant()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    webhookToken: text("webhook_token"),
  },
  (table) => [
    uniqueIndex("webhook_subscription_provider_user_account_config_unique").on(
      table.provider,
      table.userId,
      table.accountId,
      table.config
    ),
    index("webhook_subscription_provider_user_idx").on(
      table.provider,
      table.userId
    ),
    index("webhook_subscription_provider_account_idx").on(
      table.provider,
      table.accountId
    ),
  ]
);

export type WebhookSubscriptionSelect =
  typeof webhookSubscriptionTable.$inferSelect;
export type WebhookSubscriptionInsert =
  typeof webhookSubscriptionTable.$inferInsert;
