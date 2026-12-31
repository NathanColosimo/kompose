import { waitUntil } from "@vercel/functions";
import { Effect } from "effect";
import { authed } from "../..";
import { pluginServers } from "../../plugin-servers";
import {
  closeUserSyncStream,
  createUserSyncEventIterator,
} from "../../realtime/sync";

const os = authed.sync;

export const syncRouter = {
  close: os.close.handler(({ context, input }) =>
    closeUserSyncStream(context.user.id, input.streamId)
  ),
  events: os.events.handler(({ context, input, signal }) => {
    const userId = context.user.id;
    // The stream doesn't wait for the plugins, and leaving doesn't stop them.
    for (const [pluginId, { onClientConnect }] of Object.entries(
      pluginServers
    )) {
      if (!onClientConnect) {
        continue;
      }
      waitUntil(
        Effect.runPromiseWith(context["effect/context"])(
          onClientConnect(userId).pipe(
            Effect.catchCause((cause) =>
              Effect.logError("PLUGIN_CONNECT_WORK_FAILED", {
                cause,
                pluginId,
                userId,
              })
            )
          )
        )
      );
    }

    return createUserSyncEventIterator(userId, {
      signal,
      streamId: input?.streamId,
    });
  }),
};
