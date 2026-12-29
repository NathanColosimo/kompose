import { appRuntime } from "@kompose/api/runtime";
import { receiveWebhook } from "@kompose/api/webhooks/receive";
import { waitUntil } from "@vercel/functions";
import { defineHandler } from "nitro";

/**
 * Calls from outside services, such as Google Calendar push notifications.
 * Some verify a new webhook URL with a GET. Replies once the source's handler
 * has checked the call, and keeps the function alive for the handler's work.
 * See documents/plugins.md.
 */
export default defineHandler(async ({ context, req }) => {
  const { response, work } = await receiveWebhook(
    context.params?.source ?? "",
    req
  );
  if (work) {
    waitUntil(appRuntime.runPromise(work));
  }
  return response;
});
