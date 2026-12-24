"use client";

import { useSetAtom } from "jotai";
import { useEffect } from "react";
import { refreshTodayAtom } from "../atoms/current-date";

const REFRESH_INTERVAL_MS = 60_000;

/**
 * Web subscribes to focus/visibility. Native has no need to: iOS runs an
 * overdue timer as soon as the app returns, before it's called active.
 */
export type SubscribeToResume = (refresh: () => void) => () => void;

/** Refresh today/now every minute and on resume so an open app stays correct across midnight. */
export function useTodayTick(
  subscribeToResume?: SubscribeToResume,
  canMoveCalendar?: (wasSuspended: boolean) => boolean
) {
  const refreshToday = useSetAtom(refreshTodayAtom);

  useEffect(() => {
    let refreshedAt = Date.now();
    const refresh = () => {
      const now = Date.now();
      // The timer missed a turn: the app or the computer was asleep, so
      // nobody was looking.
      const wasSuspended = now - refreshedAt > 2 * REFRESH_INTERVAL_MS;
      refreshedAt = now;
      refreshToday(canMoveCalendar?.(wasSuspended) ?? wasSuspended);
    };

    const interval = setInterval(refresh, REFRESH_INTERVAL_MS);
    const unsubscribeResume = subscribeToResume?.(refresh);

    return () => {
      clearInterval(interval);
      unsubscribeResume?.();
    };
  }, [canMoveCalendar, refreshToday, subscribeToResume]);
}
