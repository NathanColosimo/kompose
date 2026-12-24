import z from "zod";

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

export const tasksSyncEventSchema = z.object({
  payload: z.object({}).strict(),
  type: z.literal("tasks"),
});

export const tagsSyncEventSchema = z.object({
  payload: z.object({}).strict(),
  type: z.literal("tags"),
});

/**
 * A plugin wrote day metrics or activities, or one that the phone feeds was
 * connected or disconnected. Clients read their connections and `days.list`
 * again.
 */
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
  tagsSyncEventSchema,
  daysSyncEventSchema,
  reconnectSyncEventSchema,
  keepaliveSyncEventSchema,
]);

export type SyncEvent = z.infer<typeof syncEventSchema>;
