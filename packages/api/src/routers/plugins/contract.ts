import { connectionSelectSchema } from "@kompose/db/schema/connection";
import { devicePluginIdSchema } from "@kompose/plugins";
import { oc } from "@orpc/contract";
import { z } from "zod";

/**
 * A plugin the user connected, with the provider account's profile.
 * `accountId` is the Better Auth account row; unlinking it disconnects the
 * plugin. A plugin the phone feeds has no account: `accountId` is null, and
 * `syncedAt` is when the phone last sent data.
 */
const pluginConnectionSchema = connectionSelectSchema
  .pick({
    accountId: true,
    id: true,
    pluginId: true,
    status: true,
  })
  .extend({
    email: z.string(),
    image: z.string().nullable(),
    name: z.string(),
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
   * Disconnects a plugin the phone feeds, and deletes the data it sent. A
   * connection with an account is unlinked through Better Auth instead.
   */
  disconnect: oc.input(z.object({ connectionId: z.uuid() })).output(z.null()),
};

export type PluginConnection = z.infer<typeof pluginConnectionSchema>;
