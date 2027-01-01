import { expect, mock, test } from "bun:test";
import { Context, Effect, Logger, Tracer } from "effect";
import type { AppServices } from "../runtime";

mock.module("@kompose/env", () => ({
  env: { GOOGLE_WEBHOOK_TOKEN: "channel-token" },
}));
const googleWork = mock((): Effect.Effect<void> => Effect.void);
mock.module("./webhook-service", () => ({
  handleGoogleNotification: googleWork,
  renewDueWatches: () => Effect.void,
}));
mock.module("../routers/google-cal/sync", () => ({
  syncRecentCalendars: () => Effect.void,
}));
mock.module("../routers/whoop/service", () => ({ WhoopService: {} }));
mock.module("../routers/cronometer/service", () => ({
  CronometerService: {},
}));
const { receiveWebhook } = await import("./receive");

function googleCall(token: string) {
  return new Request("https://kompose.test/api/webhooks/google-calendar", {
    headers: {
      "x-goog-channel-id": "channel",
      "x-goog-channel-token": token,
      "x-goog-resource-id": "resource",
    },
    method: "POST",
  });
}

// "constructor" is on every object, so it would pass a plain key lookup.
test("a source that isn't a plugin ID gets a 404", async () => {
  const result = await receiveWebhook(
    "constructor",
    new Request("https://kompose.test/api/webhooks/constructor")
  );

  expect(result.response.status).toBe(404);
  expect(result.work).toBeUndefined();
});

test("a call the handler rejects does no work", async () => {
  const result = await receiveWebhook(
    "google-calendar",
    googleCall("wrong-token")
  );

  expect(result.response.status).toBe(400);
  expect(result.work).toBeUndefined();
});

test("a call the handler accepts is answered with work to run after", async () => {
  const result = await receiveWebhook(
    "google-calendar",
    googleCall("channel-token")
  );

  expect(result.response.status).toBe(200);
  expect(result.work).toBeDefined();
});

test("work that crashes logs one line without the error, and fails its span", async () => {
  googleWork.mockReturnValueOnce(Effect.die(new Error("Failed query: select")));
  const logs: unknown[] = [];
  const spans: Tracer.NativeSpan[] = [];
  const { work } = await receiveWebhook(
    "google-calendar",
    googleCall("channel-token")
  );

  await Effect.runPromise(
    (work ?? Effect.void).pipe(
      Effect.withTracer(
        Tracer.make({
          span: (options) => {
            const span = new Tracer.NativeSpan(options);
            spans.push(span);
            return span;
          },
        })
      ),
      Effect.provide(
        Logger.layer([Logger.make(({ message }) => logs.push(message))])
      ),
      // The stubbed work uses no service.
      Effect.provide(Context.empty() as Context.Context<AppServices>)
    )
  );

  expect(logs).toEqual([
    [
      "WEBHOOK_WORK_FAILED",
      {
        error: "Defect, see the Webhook.work span",
        source: "google-calendar",
      },
    ],
  ]);
  expect(spans).toMatchObject([
    { name: "Webhook.work", status: { exit: { _tag: "Failure" } } },
  ]);
});
