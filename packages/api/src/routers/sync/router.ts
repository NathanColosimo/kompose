import { Effect } from "effect";
import { authed } from "../..";
import { pluginServers } from "../../plugin-servers";
import { createUserSyncEventIterator } from "../../realtime/sync";

const os = authed.sync;

export const syncRouter = {
  events: os.events.handler(({ context, signal }) => {
    const userId = context.user.id;
    // Fire-and-forget: the stream shouldn't wait on any plugin.
    for (const [pluginId, { onClientConnect }] of Object.entries(
      pluginServers
    )) {
      if (!onClientConnect) {
        continue;
      }
      Effect.runForkWith(context["effect/context"])(
        onClientConnect(userId).pipe(
          Effect.catchCause((cause) =>
            Effect.logError("PLUGIN_CONNECT_WORK_FAILED", {
              cause,
              pluginId,
              userId,
            })
          )
        )
      );
    }

    return createUserSyncEventIterator(userId, signal);
  }),
};
