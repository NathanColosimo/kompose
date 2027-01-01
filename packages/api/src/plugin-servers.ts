import type { PluginId } from "@kompose/plugins";
import { Effect } from "effect";
import type { Temporal } from "temporal-polyfill";
import { CronometerService } from "./routers/cronometer/service";
import { syncRecentCalendars } from "./routers/google-cal/sync";
import { WhoopService } from "./routers/whoop/service";
import type { AppServices } from "./runtime";
import { handleGoogleCalendarWebhook } from "./webhooks/google-cal/notification";
import type { WebhookHandler } from "./webhooks/receive";
import { renewDueWatches } from "./webhooks/webhook-service";
import { handleWhoopWebhook } from "./webhooks/whoop";

/** Work the API runs for a plugin and logs if it fails. */
type PluginWork = Effect.Effect<void, unknown, AppServices>;

/**
 * What a plugin does on the server besides its own router. A plugin leaves
 * out what it doesn't need. See documents/plugins.md.
 */
interface PluginServer {
  /** Runs for a user when one of their clients connects. */
  onClientConnect?: (userId: string) => PluginWork;
  /**
   * For a plugin that fetches its data: stores the days of a read that it
   * never stored, before the read answers. It runs on every read and finds
   * the user's own connections, so it does nothing for a user who has none.
   * See "Keeping the rows current" in documents/plugins.md.
   */
  syncMissingDays?: (
    userId: string,
    startDate: Temporal.PlainDate,
    endDate: Temporal.PlainDate
  ) => PluginWork;
  /** Answers the service's calls to `/api/webhooks/<plugin ID>`. */
  webhook?: WebhookHandler;
}

/** Every plugin's server side. A new plugin ID doesn't compile without an entry. */
export const pluginServers: Record<PluginId, PluginServer> = {
  "apple-health": {},
  cronometer: {
    onClientConnect: (userId) =>
      CronometerService.use((cronometer) => cronometer.syncRecent(userId)),
    syncMissingDays: (userId, startDate, endDate) =>
      CronometerService.use((cronometer) =>
        cronometer.syncMissing(userId, startDate, endDate)
      ),
  },
  "google-calendar": {
    onClientConnect: (userId) =>
      renewDueWatches(userId).pipe(Effect.andThen(syncRecentCalendars(userId))),
    webhook: handleGoogleCalendarWebhook,
  },
  whoop: {
    onClientConnect: (userId) =>
      WhoopService.use((whoop) => whoop.syncRecent(userId)),
    syncMissingDays: (userId, startDate, endDate) =>
      WhoopService.use((whoop) =>
        whoop.syncMissing(userId, startDate, endDate)
      ),
    webhook: handleWhoopWebhook,
  },
};
