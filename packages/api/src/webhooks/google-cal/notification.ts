import { env } from "@kompose/env";
import { handleGoogleNotification } from "../webhook-service";

/**
 * Google Calendar push notifications. Google sends only `X-Goog-*` headers
 * naming the channel. The work looks up which calendar changed, clears its
 * cache, and tells the user's clients to refetch.
 */
export function handleGoogleCalendarWebhook(request: Request) {
  const channelId = request.headers.get("x-goog-channel-id");
  const resourceId = request.headers.get("x-goog-resource-id");
  const resourceState = request.headers.get("x-goog-resource-state");
  if (!(channelId && resourceId)) {
    return {
      response: new Response("Missing Google channel headers", { status: 400 }),
    };
  }
  if (
    request.headers.get("x-goog-channel-token") !== env.GOOGLE_WEBHOOK_TOKEN
  ) {
    return {
      response: new Response("Invalid Google channel token", { status: 400 }),
    };
  }

  return {
    response: new Response("OK"),
    work: handleGoogleNotification({ channelId, resourceId, resourceState }),
  };
}
