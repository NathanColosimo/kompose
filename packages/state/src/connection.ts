import { onlineManager } from "@tanstack/react-query";
import { atom } from "jotai";
import { uuidv7 } from "uuidv7";

/**
 * This running app: one tab, window or phone. Every request carries it, so the
 * app can tell the live update of its own save from a change made elsewhere.
 */
export const CLIENT_ID = uuidv7();

/**
 * Whether Kompose can't be reached (`useRealtimeSync` finds out), for 3 seconds
 * already: most lost connections are back by then.
 */
export const isOfflineAtom = atom(false);
isOfflineAtom.onMount = (set) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const follow = (isOnline: boolean) => {
    clearTimeout(timer);
    if (isOnline) {
      set(false);
    } else {
      timer = setTimeout(() => set(true), 3000);
    }
  };
  follow(onlineManager.isOnline());
  const stop = onlineManager.subscribe(follow);
  return () => {
    clearTimeout(timer);
    stop();
  };
};

/**
 * Ends a request that gets no answer. A connection can die without a word, and
 * then a browser waits for minutes and the phone for good. The slowest answer
 * in December 2026 took 3 seconds. The live stream has its own limit, and a
 * first Apple Health upload can hold years.
 */
export function withTimeLimit(
  signal: AbortSignal | null | undefined,
  [router]: readonly string[]
) {
  if (router === "sync" || router === "days") {
    return signal;
  }
  const limit = AbortSignal.timeout(20_000);
  return signal ? AbortSignal.any([signal, limit]) : limit;
}
