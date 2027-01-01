import { z } from "zod";

export const GOOGLE_CALENDAR_LIST_SYNC_CALENDAR_ID = "__calendar_list__";

export const googleCalendarSyncEventSchema = z.object({
  payload: z
    .object({
      accountId: z.string().min(1),
      calendarId: z.string().min(1),
    })
    .strict(),
  type: z.literal("google-calendar"),
});

/** `tags` when it was a tag that changed: clients read their tags again too. */
export const tasksSyncEventSchema = z.object({
  payload: z.object({ tags: z.literal(true).optional() }).strict(),
  type: z.literal("tasks"),
});

/** Clients refresh both `plugins.connections` and `days.list`. */
export const daysSyncEventSchema = z.object({
  payload: z.object({}).strict(),
  type: z.literal("days"),
});

export const reconnectSyncEventSchema = z.object({
  payload: z.object({}).strict(),
  type: z.literal("reconnect"),
});

export const keepaliveSyncEventSchema = z.object({
  payload: z.object({}).strict(),
  type: z.literal("keepalive"),
});

export const syncEventSchema = z.discriminatedUnion("type", [
  googleCalendarSyncEventSchema,
  tasksSyncEventSchema,
  daysSyncEventSchema,
  reconnectSyncEventSchema,
  keepaliveSyncEventSchema,
]);

export type SyncEvent = z.infer<typeof syncEventSchema>;
