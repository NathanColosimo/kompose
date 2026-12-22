"use client";

import { GOOGLE_CALENDAR_LIST_SYNC_CALENDAR_ID } from "@kompose/api/realtime/events";
import type { SyncEvent } from "@kompose/api/routers/sync/contract";
import type { QueryClient } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import React from "react";
import { refreshDayData } from "../atoms/day-data";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { useStateConfig } from "../config";
import { retryFailedQueries } from "../failed-queries";
import {
  GOOGLE_CALENDARS_QUERY_KEY,
  GOOGLE_EVENT_MASTER_QUERY_KEY,
  GOOGLE_EVENTS_QUERY_KEY,
  getGoogleCalendarsQueryKey,
  invalidateGoogleEventQueries,
} from "../google-calendar-query-keys";
import { refreshQueries } from "../refresh-queries";
import {
  afterSilence,
  failWaitingRequests,
  heardFromServer,
} from "../time-limit";

const BASE_RECONNECT_DELAY_MS = 1000;
const MAX_RECONNECT_DELAY_MS = 30_000;
const BACKGROUND_DISCONNECT_DELAY_MS = 30_000;
// The server sends a keepalive at once and then every 10 seconds. A
// connection this quiet has missed two and is taken for dead.
const SILENCE_LIMIT_S = 20;
// One missed is enough for a connection that hasn't had its first yet, or
// when the app returns or the network changes.
const MISSED_KEEPALIVE_S = 12;

export interface RealtimeSyncOptions {
  enabled?: boolean;
  foreground?: boolean;
  userId?: string;
}

interface RealtimeDocument {
  addEventListener?: (type: string, listener: () => void) => void;
  hasFocus?: () => boolean;
  removeEventListener?: (type: string, listener: () => void) => void;
  visibilityState?: string;
}

interface RealtimeWindow {
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function getReconnectDelayMs(attempt: number): number {
  const delay = Math.min(
    BASE_RECONNECT_DELAY_MS * 2 ** Math.max(0, attempt),
    MAX_RECONNECT_DELAY_MS
  );
  // Spread out, so clients that lost the server together don't all return in
  // the same second.
  return delay * (0.8 + 0.4 * Math.random());
}

function getRealtimeDocument(): RealtimeDocument | undefined {
  return (globalThis as { document?: RealtimeDocument }).document;
}

function getRealtimeWindow(): RealtimeWindow | undefined {
  return (globalThis as { window?: RealtimeWindow }).window;
}

function canKeepRealtimeConnected(): boolean {
  const currentDocument = getRealtimeDocument();
  if (!currentDocument) {
    return true;
  }

  if (currentDocument.visibilityState !== "visible") {
    return false;
  }

  if (typeof currentDocument.hasFocus === "function") {
    return currentDocument.hasFocus();
  }

  return true;
}

function refreshSyncQueries(
  queryClient: QueryClient,
  event: SyncEvent | { type: "catch-up" }
) {
  switch (event.type) {
    case "catch-up":
      refreshQueries(queryClient, TASKS_QUERY_KEY, "all");
      refreshQueries(queryClient, TAGS_QUERY_KEY);
      refreshQueries(queryClient, GOOGLE_CALENDARS_QUERY_KEY, "all");
      refreshQueries(queryClient, GOOGLE_EVENTS_QUERY_KEY);
      refreshQueries(queryClient, GOOGLE_EVENT_MASTER_QUERY_KEY);
      refreshDayData(queryClient);
      return;
    case "google-calendar":
      if (event.payload.calendarId === GOOGLE_CALENDAR_LIST_SYNC_CALENDAR_ID) {
        refreshQueries(
          queryClient,
          getGoogleCalendarsQueryKey(event.payload.accountId),
          "all"
        );
      } else {
        invalidateGoogleEventQueries(queryClient, [event.payload]);
      }
      return;
    case "tasks":
      refreshQueries(queryClient, TASKS_QUERY_KEY, "all");
      return;
    case "days":
      refreshDayData(queryClient);
      return;
    case "keepalive":
    case "reconnect":
      return;
    default:
      event satisfies never;
  }
}

/**
 * Keeps what's on screen up to date from the server's live stream. Returns a
 * function to call when the network may be back, which reconnects at once
 * unless the stream is known to work.
 */
export function useRealtimeSync({
  enabled = true,
  foreground,
  userId,
}: RealtimeSyncOptions) {
  const queryClient = useQueryClient();
  const { orpc } = useStateConfig();
  const activityHandler = React.useRef<(() => void) | undefined>(undefined);
  const isForeground = React.useEffectEvent(
    () => foreground ?? canKeepRealtimeConnected()
  );

  React.useEffect(() => {
    if (!(enabled && userId)) {
      return;
    }

    let cancelled = false;
    let hasMissedChanges = false;
    let lastHeardAt = 0;
    let reconnectAttempts = 0;
    let reconnectsAtOnce = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let stopListening: (() => void) | undefined;
    let backgroundDisconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let connection: AbortController | undefined;

    const disconnect = () => {
      clearTimeout(reconnectTimer);
      stopListening?.();
      connection?.abort();
    };

    const disconnectAfterSilence = (seconds: number) => {
      lastHeardAt = Date.now();
      stopListening?.();
      stopListening = afterSilence(seconds, () => {
        failWaitingRequests();
        disconnect();
      });
    };

    const scheduleReconnect = (immediate: boolean) => {
      clearTimeout(reconnectTimer);
      if (cancelled || !isForeground()) {
        return;
      }
      if (immediate) {
        reconnectAttempts = 0;
        reconnectTimer = setTimeout(connect, 0);
        return;
      }
      reconnectTimer = setTimeout(
        connect,
        getReconnectDelayMs(reconnectAttempts)
      );
      reconnectAttempts += 1;
    };

    const handleConnectionActivity = () => {
      if (isForeground()) {
        clearTimeout(backgroundDisconnectTimer);
        backgroundDisconnectTimer = undefined;
        if (!connection) {
          scheduleReconnect(true);
        } else if (Date.now() - lastHeardAt > MISSED_KEEPALIVE_S * 1000) {
          reconnectsAtOnce = true;
          disconnect();
        }
        return;
      }

      backgroundDisconnectTimer ??= setTimeout(() => {
        backgroundDisconnectTimer = undefined;
        if (!isForeground()) {
          disconnect();
        }
      }, BACKGROUND_DISCONNECT_DELAY_MS);
    };

    const consumeIterator = async (
      iterator: AsyncIterator<SyncEvent>,
      signal: AbortSignal
    ) => {
      let firstEvent = true;

      while (true) {
        // biome-ignore lint/performance/noAwaitInLoops: sequential async iterator
        const next = await iterator.next();
        signal.throwIfAborted();
        if (next.done) {
          return;
        }

        heardFromServer();
        // The server sends its first keepalive only after Redis subscribes.
        disconnectAfterSilence(SILENCE_LIMIT_S);
        refreshSyncQueries(
          queryClient,
          hasMissedChanges ? { type: "catch-up" } : next.value
        );
        hasMissedChanges = false;
        if (firstEvent) {
          retryFailedQueries(queryClient);
        } else {
          // Not at the first event: a stream that ends right after it would
          // be opened again every second, each time with a full reload.
          reconnectAttempts = 0;
        }
        firstEvent = false;

        if (next.value.type === "reconnect") {
          reconnectsAtOnce = true;
          return;
        }
      }
    };

    const connect = async () => {
      if (cancelled || connection || !isForeground()) {
        return;
      }

      connection = new AbortController();
      const { signal } = connection;
      let iterator: AsyncIterator<SyncEvent> | undefined;
      reconnectsAtOnce = false;
      disconnectAfterSilence(MISSED_KEEPALIVE_S);
      try {
        iterator = await orpc.sync.events(undefined, { signal });
        if (!signal.aborted && isForeground()) {
          await consumeIterator(iterator, signal);
        }
      } catch {
        // Acquisition and stream failures use the same reconnect delay.
      } finally {
        disconnect();
        try {
          await iterator?.return?.();
        } catch {
          // Expo may throw when the server has already closed the ReadableStream.
        }
        connection = undefined;
        hasMissedChanges = true;
        scheduleReconnect(reconnectsAtOnce);
      }
    };

    connect();

    const realtimeWindow = getRealtimeWindow();
    const realtimeDocument = getRealtimeDocument();
    activityHandler.current = handleConnectionActivity;

    if (realtimeWindow && realtimeDocument) {
      realtimeWindow.addEventListener?.("online", handleConnectionActivity);
      realtimeWindow.addEventListener?.("focus", handleConnectionActivity);
      realtimeWindow.addEventListener?.("blur", handleConnectionActivity);
      realtimeDocument.addEventListener?.(
        "visibilitychange",
        handleConnectionActivity
      );
      // Chrome keeps a page you leave for Back, but frozen: its 30 s timer
      // never fires, and an open stream makes Chrome drop the page in 60 s.
      realtimeWindow.addEventListener?.("pagehide", disconnect);
    }

    return () => {
      cancelled = true;
      activityHandler.current = undefined;
      clearTimeout(backgroundDisconnectTimer);
      disconnect();
      if (realtimeWindow && realtimeDocument) {
        realtimeWindow.removeEventListener?.(
          "online",
          handleConnectionActivity
        );
        realtimeWindow.removeEventListener?.("focus", handleConnectionActivity);
        realtimeWindow.removeEventListener?.("blur", handleConnectionActivity);
        realtimeDocument.removeEventListener?.(
          "visibilitychange",
          handleConnectionActivity
        );
        realtimeWindow.removeEventListener?.("pagehide", disconnect);
      }
    };
  }, [enabled, orpc, queryClient, userId]);

  React.useEffect(() => {
    if (foreground !== undefined) {
      activityHandler.current?.();
    }
  }, [foreground]);

  return React.useCallback(() => activityHandler.current?.(), []);
}
