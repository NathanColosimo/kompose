import { createSubscriber, redis } from "@kompose/redis";
import { SpanKind, trace } from "@opentelemetry/api";
import type { Cause } from "effect";
import { Effect, Queue, Stream } from "effect";
import type { SyncEvent } from "./events";
import { syncEventSchema } from "./events";

const USER_CHANNEL_PREFIX = "user";
const RECONNECT_EVENT_AFTER_MS = 11 * 60 * 1000;
const KEEPALIVE_INTERVAL_MS = 10_000;
const tracer = trace.getTracer("sync");

function getUserSyncChannel(userId: string): string {
  return `${USER_CHANNEL_PREFIX}:${userId}`;
}

/**
 * Publish a sync event to a user's Redis channel. Best effort: a failed
 * publish is logged as SYNC_PUBLISH_ERROR and never fails the caller.
 */
export const publishToUser = Effect.fn("sync.publish")(
  function* (userId: string, event: SyncEvent) {
    yield* Effect.annotateCurrentSpan("userId", userId);
    yield* Effect.annotateCurrentSpan("eventType", event.type);
    yield* Effect.tryPromise({
      catch: String,
      try: () =>
        redis.publish(getUserSyncChannel(userId), JSON.stringify(event)),
    });
  },
  Effect.catch((error) =>
    Effect.logError("SYNC_PUBLISH_ERROR", { message: error })
  )
);

/** Any instance can get this call, so the stream's own channel carries it. */
export async function closeUserSyncStream(userId: string, streamId: string) {
  await redis.publish(getUserSyncChannel(userId), JSON.stringify(streamId));
}

/** See documents/services.md for how a stream ends. */
export async function* createUserSyncEventIterator(
  userId: string,
  { signal, streamId }: { signal?: AbortSignal; streamId?: string } = {}
): AsyncGenerator<SyncEvent, void, unknown> {
  const channel = getUserSyncChannel(userId);
  // Lasts longer than its request's span, so it's a root of its own, which the
  // exporter waits for. See documents/otel.md.
  const connectionSpan = tracer.startSpan("sync.connection", {
    kind: SpanKind.CONSUMER,
    root: true,
  });
  connectionSpan.setAttribute("userId", userId);
  connectionSpan.setAttribute("channel", channel);

  const queue = Effect.runSync(Queue.unbounded<SyncEvent, Cause.Done>());
  const close = () => Queue.endUnsafe(queue);
  const subscriber = createSubscriber();
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let keepaliveTimer: ReturnType<typeof setInterval> | undefined;
  let messagesReceived = 0;

  subscriber.on("message", (_channel, message) => {
    try {
      const data: unknown = JSON.parse(message);
      if (data === streamId) {
        close();
        return;
      }
      const parsed = syncEventSchema.safeParse(data);
      if (!parsed.success) {
        return;
      }
      messagesReceived += 1;
      connectionSpan.addEvent("sync.message_received", {
        eventType: parsed.data.type,
        messageNumber: messagesReceived,
      });
      Queue.offerUnsafe(queue, parsed.data);
    } catch (error) {
      connectionSpan.recordException(
        error instanceof Error ? error : new Error(String(error))
      );
    }
  });

  // The connection carries only this channel. If it drops, end the stream so
  // the client reconnects and catches up instead of missing events.
  subscriber.on("close", close);
  if (signal?.aborted) {
    close();
  }
  signal?.addEventListener("abort", close, { once: true });

  try {
    await subscriber.subscribe(channel);
    connectionSpan.addEvent("sync.subscribed");

    const keepalive = () =>
      Queue.offerUnsafe(queue, { payload: {}, type: "keepalive" });
    keepalive();
    keepaliveTimer = setInterval(keepalive, KEEPALIVE_INTERVAL_MS);

    reconnectTimer = setTimeout(() => {
      Queue.offerUnsafe(queue, { payload: {}, type: "reconnect" });
      close();
    }, RECONNECT_EVENT_AFTER_MS);

    for await (const event of Stream.toAsyncIterable(Stream.fromQueue(queue))) {
      yield event;

      if (event.type === "reconnect") {
        connectionSpan.addEvent("sync.reconnect_triggered");
        return;
      }
    }
  } finally {
    signal?.removeEventListener("abort", close);
    clearInterval(keepaliveTimer);
    clearTimeout(reconnectTimer);
    close();

    connectionSpan.setAttribute("messagesReceived", messagesReceived);

    // Closing the connection drops its subscription.
    subscriber.disconnect();
    connectionSpan.end();
  }
}
