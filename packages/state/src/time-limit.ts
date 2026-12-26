// The live stream sends a keepalive every 10 seconds, so a server that can be
// reached is never silent for this long while the app is on screen.
const SILENCE_LIMIT_S = 15;
// A save can wait this long for Google. After that its connection has died,
// even if the live stream speaks over another.
const ANSWER_LIMIT_S = 60;

/** How many pieces of anything the server has sent. */
let piecesHeard = 0;

export function heardFromServer() {
  piecesHeard += 1;
}

/**
 * Calls `onSilence` after `seconds` in which nothing at all came from the
 * server, or after `atMost`. Any answer counts: on a slow line one can keep
 * the others waiting. It counts while the app runs, so what arrived while it
 * was suspended or busy is read before it's missed. Returns a function that
 * stops it.
 */
export function afterSilence(
  seconds: number,
  onSilence: () => void,
  atMost = Number.POSITIVE_INFINITY
) {
  let heard = piecesHeard;
  let silentFor = 0;
  let waited = 0;
  const timer = setInterval(() => {
    waited += 1;
    silentFor = heard === piecesHeard ? silentFor + 1 : 0;
    heard = piecesHeard;
    if (silentFor >= seconds || waited >= atMost) {
      clearInterval(timer);
      onSilence();
    }
  }, 1000);
  return () => clearInterval(timer);
}

/** Gives up each request that is still waiting for its answer. */
const waiting = new Set<() => void>();

/**
 * Fails every request still waiting, for when the connection has died. A new
 * one that speaks would otherwise keep those on the old one waiting too.
 */
export function failWaitingRequests() {
  for (const giveUp of waiting) {
    giveUp();
  }
}

/** Reads an answer in the pieces it comes in, so that each counts as heard. */
async function readAnswer(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (true) {
    // biome-ignore lint/performance/noAwaitInLoops: each piece follows the last.
    const { done, value } = await reader.read();
    if (done) {
      return text + decoder.decode();
    }
    heardFromServer();
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * Fails a request once the server has gone silent, as fetch fails one that
 * can't be sent. A connection can die without either end noticing, and then
 * Expo's fetch waits forever and a browser for minutes.
 */
export function withTimeLimit<Url>(
  fetch: (url: Url, init: RequestInit) => Promise<Response>
) {
  return async (url: Url, init: RequestInit = {}) => {
    const { signal } = init;
    signal?.throwIfAborted();
    const limit = new AbortController();
    const giveUp = () => limit.abort();
    // Not `AbortSignal.any`: Safari forgets the signal it makes once nothing
    // else holds it, and the request is then never stopped.
    signal?.addEventListener("abort", giveUp);
    let isLiveStream = false;
    let stop = afterSilence(SILENCE_LIMIT_S, giveUp, ANSWER_LIMIT_S);
    waiting.add(giveUp);
    try {
      const response = await fetch(url, { ...init, signal: limit.signal });
      stop();
      const type = response.headers.get("content-type");
      // From a network that puts its own page first. oRPC and Better Auth take
      // it for an answer that worked, and the app would crash on what it says.
      if (response.ok && type?.startsWith("text/html")) {
        throw new TypeError("A web page came in place of an answer");
      }
      heardFromServer();
      isLiveStream = Boolean(type?.startsWith("text/event-stream"));
      if (!response.body || isLiveStream) {
        return response;
      }
      stop = afterSilence(SILENCE_LIMIT_S, giveUp);
      return new Response(await readAnswer(response.body), response);
    } catch (error) {
      signal?.throwIfAborted();
      throw limit.signal.aborted ? new TypeError("No answer in time") : error;
    } finally {
      stop();
      waiting.delete(giveUp);
      // A live stream is still open, and this is how its caller stops it.
      if (!isLiveStream) {
        signal?.removeEventListener("abort", giveUp);
      }
    }
  };
}
