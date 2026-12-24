"use client";

import { useSetAtom } from "jotai";
import { useEffect } from "react";
import { todayTickAtom } from "../atoms/current-date";

const MINUTE_MS = 60_000;

/** Web subscribes to focus/visibility; native subscribes to AppState active transitions. */
export type SubscribeToResume = (refresh: () => void) => () => void;

/** Refresh today/now on the minute, with the clock, and on resume. */
export function useTodayTick(subscribeToResume?: SubscribeToResume) {
  const setTick = useSetAtom(todayTickAtom);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waitForNextMinute = () => {
      timer = setTimeout(refresh, MINUTE_MS - (Date.now() % MINUTE_MS));
    };
    // On resume too: the wait stood still while the computer slept.
    const refresh = () => {
      setTick((prev) => prev + 1);
      clearTimeout(timer);
      waitForNextMinute();
    };
    waitForNextMinute();
    const unsubscribeResume = subscribeToResume?.(refresh);

    return () => {
      clearTimeout(timer);
      unsubscribeResume?.();
    };
  }, [setTick, subscribeToResume]);
}
