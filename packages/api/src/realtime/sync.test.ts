import { expect, mock, test } from "bun:test";
import { EventEmitter } from "node:events";
import type { SyncEvent } from "./events";
import type { createUserSyncEventIterator } from "./sync";

async function subscribe(
  options?: Parameters<typeof createUserSyncEventIterator>[1]
) {
  // oxlint-disable-next-line unicorn/prefer-event-target -- Redis clients are EventEmitters
  const subscriber = Object.assign(new EventEmitter(), {
    disconnect: mock(),
    subscribe: mock(),
  });
  mock.module("@kompose/redis", () => ({
    createSubscriber: () => subscriber,
    redis: {},
  }));
  const sync = await import("./sync");
  const events = sync.createUserSyncEventIterator("test", options);
  expect((await events.next()).value).toEqual({
    payload: {},
    type: "keepalive",
  });
  const send = (event: unknown) =>
    subscriber.emit("message", "user:test", JSON.stringify(event));
  return { events, send, subscriber };
}

test("a dropped subscription drains only the updates received before close", async () => {
  const { events, send, subscriber } = await subscribe();
  const tasks: SyncEvent = { payload: {}, type: "tasks" };
  const days: SyncEvent = { payload: {}, type: "days" };
  send(tasks);
  send({ type: "invalid" });
  send(days);
  subscriber.emit("close");
  send(tasks);

  expect(await Array.fromAsync(events)).toEqual([tasks, days]);
  expect(subscriber.disconnect).toHaveBeenCalledTimes(1);
});

test("abort ends a pending read without waiting for the next keepalive", async () => {
  const controller = new AbortController();
  const { events, subscriber } = await subscribe({
    signal: controller.signal,
  });
  const pending = events.next();
  controller.abort();

  expect((await pending).done).toBe(true);
  expect(subscriber.disconnect).toHaveBeenCalledTimes(1);
});

test("a client's close ends its own stream, not the user's others", async () => {
  const { events, send, subscriber } = await subscribe({ streamId: "this" });
  const tasks: SyncEvent = { payload: {}, type: "tasks" };
  send("another");
  send(tasks);
  send("this");

  expect(await Array.fromAsync(events)).toEqual([tasks]);
  expect(subscriber.disconnect).toHaveBeenCalledTimes(1);
});

test("reconnect ends the stream even with more updates queued", async () => {
  const { events, send, subscriber } = await subscribe();
  const reconnect: SyncEvent = { payload: {}, type: "reconnect" };
  send(reconnect);
  send({ payload: {}, type: "days" });

  expect(await Array.fromAsync(events)).toEqual([reconnect]);
  expect(subscriber.disconnect).toHaveBeenCalledTimes(1);
});
