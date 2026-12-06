import { connectionSelectSchema } from "@kompose/db/schema/connection";
import { devicePluginIdSchema } from "@kompose/plugins";
import { oc } from "@orpc/contract";
import { z } from "zod";

/**
 * A plugin the user connected, with the provider account's profile.
 * `providerAccountId` is the provider's own ID for the account, which Google
 * Calendar requests name (the account ID invariant in documents/caching.md).
 * A plugin the phone feeds has no account: it is null, and `syncedAt` is when
 * the phone last sent data.
 */
const pluginConnectionSchema = connectionSelectSchema
  .pick({
    id: true,
    pluginId: true,
    status: true,
  })
  .extend({
    email: z.string(),
    image: z.string().nullable(),
    name: z.string(),
    providerAccountId: z.string().nullable(),
    syncedAt: z.iso.datetime().nullable(),
  });

export const pluginsContract = {
  /** Connects a plugin the phone feeds. Connecting it again changes nothing. */
  connect: oc
    .input(z.object({ pluginId: devicePluginIdSchema }))
    .output(z.null()),
  connections: oc
    .input(z.object({}).optional())
    .output(z.array(pluginConnectionSchema)),
  /**
   * Disconnects a connection and deletes the data stored for it. One with an
   * account unlinks that account, after the plugin's unlink cleanup. Refused
   * with `BAD_REQUEST` for the last account the user can sign in with.
   */
  disconnect: oc
    .errors({ BAD_REQUEST: {} })
    .input(z.object({ connectionId: z.uuid() }))
    .output(z.null()),
};

export type PluginConnection = z.infer<typeof pluginConnectionSchema>;
