import { expect, mock, test } from "bun:test";
import { EventEmitter } from "node:events";
import type { SyncEvent } from "./events";

async function subscribe(signal?: AbortSignal) {
  const subscriber = Object.assign(new EventEmitter(), {
    disconnect: mock(),
    subscribe: mock(),
  });
  mock.module("@kompose/redis", () => ({
    createSubscriber: () => subscriber,
    redis: {},
  }));
  const { createUserSyncEventIterator } = await import("./sync");
  const events = createUserSyncEventIterator("test", signal);
  expect((await events.next()).value).toEqual({
    payload: {},
    type: "keepalive",
  });
  return { events, subscriber };
}

test("a dropped subscription drains only the updates received before close", async () => {
  const { events, subscriber } = await subscribe();
  const tasks: SyncEvent = { payload: {}, type: "tasks" };
  const days: SyncEvent = { payload: {}, type: "days" };
  const send = (event: unknown) =>
    subscriber.emit("message", "user:test", JSON.stringify(event));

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
  const { events, subscriber } = await subscribe(controller.signal);
  const pending = events.next();
  controller.abort();

  expect((await pending).done).toBe(true);
  expect(subscriber.disconnect).toHaveBeenCalledTimes(1);
});
