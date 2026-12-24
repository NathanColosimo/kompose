import { afterEach, beforeEach, expect, test, vi } from "bun:test";
import { errorMessage } from "./errors";
import {
  failWaitingRequests,
  heardFromServer,
  withTimeLimit,
} from "./time-limit";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const TASKS_URL = "https://example.com/api/rpc/tasks/list";
const UNREACHABLE =
  "Couldn't reach Kompose. Check your connection and try again.";

/** Lets `seconds` pass, and what they set off happen. */
async function pass(seconds: number) {
  for (let i = 0; i < seconds; i += 1) {
    vi.advanceTimersByTime(1000);
    // biome-ignore lint/performance/noAwaitInLoops: one second after another.
    await Promise.resolve();
  }
}

/** Asks for the tasks, and keeps what came of it. */
function ask(answer?: Response) {
  const result = { failure: "", text: "" };
  let givenUp = false;
  const fetch = withTimeLimit(
    (_url, { signal }) =>
      new Promise((resolve, reject) => {
        signal?.addEventListener("abort", () => {
          givenUp = true;
          reject(new Error("fetch failed: canceled"));
        });
        if (answer) {
          resolve(answer);
        }
      })
  );
  const done = fetch(TASKS_URL, {})
    .then((response) => response.text())
    .then(
      (text) => {
        result.text = text;
      },
      (error) => {
        result.failure = errorMessage(error);
      }
    );
  return { done, isGivenUp: () => givenUp, result };
}

test("a request fails as a lost connection once the server has gone silent", async () => {
  const { done, result } = ask();
  await pass(14);
  expect(result.failure).toBe("");
  await pass(1);
  await done;
  expect(result.failure).toBe(UNREACHABLE);
});

test("a slow save waits while the live stream speaks, for a minute at most", async () => {
  const { done, result } = ask();
  for (let i = 0; i < 5; i += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: one keepalive after another.
    await pass(10);
    heardFromServer();
  }
  await pass(9);
  expect(result.failure).toBe("");
  await pass(1);
  await done;
  expect(result.failure).toBe(UNREACHABLE);
});

test("a request on a connection that has died fails though a new one speaks", async () => {
  const { done, result } = ask();
  await pass(5);
  failWaitingRequests();
  heardFromServer();
  await done;
  expect(result.failure).toBe(UNREACHABLE);
});

test("a long answer on a slow line is read to its end", async () => {
  let line: ReadableStreamDefaultController<Uint8Array> | undefined;
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      line = controller;
    },
  });
  const { done, isGivenUp, result } = ask(new Response(body));
  const bytes = new TextEncoder().encode("Call the café");
  for (const byte of bytes) {
    // biome-ignore lint/performance/noAwaitInLoops: one piece after another.
    await pass(10);
    line?.enqueue(new Uint8Array([byte]));
  }
  expect(isGivenUp()).toBe(false);
  line?.close();
  await done;
  expect(result).toEqual({ failure: "", text: "Call the café" });
});

test("an answer that stops half way is given up", async () => {
  const { isGivenUp } = ask(new Response(new ReadableStream()));
  await pass(16);
  expect(isGivenUp()).toBe(true);
});

const webPage = (status: number) =>
  new Response("<html></html>", {
    headers: { "content-type": "text/html; charset=utf-8" },
    status,
  });

test("a web page in place of an answer fails like a lost connection, and doesn't count as heard", async () => {
  const other = ask();
  await pass(10);
  const { done, result } = ask(webPage(200));
  await done;
  expect(result).toEqual({ failure: UNREACHABLE, text: "" });
  await pass(5);
  expect(other.isGivenUp()).toBe(true);
});

test("a web page that says it's an error is left to the caller", async () => {
  const { done, result } = ask(webPage(502));
  await done;
  expect(result).toEqual({ failure: "", text: "<html></html>" });
});

test("a live stream that has opened has no limit here, and its caller can still stop it", async () => {
  let signal: AbortSignal | null | undefined;
  const fetch = withTimeLimit((_url, init) => {
    signal = init.signal;
    return Promise.resolve(
      new Response(new ReadableStream(), {
        headers: { "content-type": "text/event-stream" },
      })
    );
  });
  const caller = new AbortController();
  await fetch(TASKS_URL, { signal: caller.signal });
  await pass(90);
  expect(signal?.aborted).toBe(false);
  caller.abort();
  expect(signal?.aborted).toBe(true);
});

test("a request its caller stops fails with the caller's reason, not as a lost connection", async () => {
  const caller = new AbortController();
  const fetch = withTimeLimit(
    (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        // As Expo's fetch fails, whatever the reason.
        signal?.addEventListener("abort", () =>
          reject(new Error("fetch failed: canceled"))
        );
      })
  );
  let failure: unknown;
  fetch(TASKS_URL, { signal: caller.signal }).catch((error) => {
    failure = error;
  });
  caller.abort();
  await pass(5);
  expect(failure).toBe(caller.signal.reason);
});

test("a request already stopped by its caller is never sent", async () => {
  const send = vi.fn(() => Promise.resolve(new Response("[]")));
  const signal = AbortSignal.abort();
  await expect(withTimeLimit(send)(TASKS_URL, { signal })).rejects.toBe(
    signal.reason
  );
  expect(send).not.toHaveBeenCalled();
});

test("a finished request no longer listens to its caller", async () => {
  let signal: AbortSignal | null | undefined;
  const fetch = withTimeLimit((_url, init) => {
    signal = init.signal;
    return Promise.resolve(new Response("[]"));
  });
  const caller = new AbortController();
  await fetch(TASKS_URL, { signal: caller.signal });
  caller.abort();
  expect(signal?.aborted).toBe(false);
});
