import { GOOGLE_CALENDAR_LIST_SYNC_CALENDAR_ID } from "@kompose/api/realtime/events";
import type { SyncEvent } from "@kompose/api/routers/sync/contract";
import type { QueryClient } from "@tanstack/react-query";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import React from "react";
import { uuidv7 } from "uuidv7";
import { refreshDayData } from "../atoms/day-data";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { useStateConfig } from "../config";
import { CLIENT_ID } from "../connection";
import { isRefusal } from "../errors";
import { retryFailedQueries } from "../failed-queries";
import {
  GOOGLE_CALENDARS_QUERY_KEY,
  GOOGLE_EVENT_MASTER_QUERY_KEY,
  GOOGLE_EVENTS_QUERY_KEY,
  getGoogleCalendarsQueryKey,
  invalidateGoogleEventQueries,
} from "../google-calendar-query-keys";
import { refreshQueries } from "../refresh-queries";

const BASE_RECONNECT_DELAY_MS = 1000;
const MAX_RECONNECT_DELAY_MS = 10_000;
const BACKGROUND_DISCONNECT_DELAY_MS = 30_000;
// If no event (including keepalive) arrives within this window, assume the
// connection is dead and force a reconnect. Must be > server keepalive
// interval (10s) to avoid false positives.
const INACTIVITY_TIMEOUT_MS = 30_000;

export interface RealtimeSyncOptions {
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
  return Math.min(
    BASE_RECONNECT_DELAY_MS * 2 ** attempt,
    MAX_RECONNECT_DELAY_MS
  );
}

function getRealtimeDocument(): RealtimeDocument | undefined {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a phone has none
  return (globalThis as { document?: RealtimeDocument }).document;
}

function getRealtimeWindow(): RealtimeWindow | undefined {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a phone has none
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
      void refreshQueries(queryClient, TASKS_QUERY_KEY, "all");
      void refreshQueries(queryClient, TAGS_QUERY_KEY, "all");
      void refreshQueries(queryClient, GOOGLE_CALENDARS_QUERY_KEY, "all");
      void refreshQueries(queryClient, GOOGLE_EVENTS_QUERY_KEY);
      void refreshQueries(queryClient, GOOGLE_EVENT_MASTER_QUERY_KEY);
      void refreshDayData(queryClient);
      return;
    case "google-calendar":
      if (event.payload.calendarId === GOOGLE_CALENDAR_LIST_SYNC_CALENDAR_ID) {
        void refreshQueries(
          queryClient,
          getGoogleCalendarsQueryKey(event.payload.accountId),
          "all"
        );
      } else {
        void invalidateGoogleEventQueries(queryClient, [event.payload]);
      }
      return;
    case "tasks":
      // Its own save reads the list again once answered (`refreshAfterLastWrite`).
      if (event.clientId !== CLIENT_ID) {
        void refreshQueries(queryClient, TASKS_QUERY_KEY, "all");
      }
      if (event.payload.tags) {
        void refreshQueries(queryClient, TAGS_QUERY_KEY, "all");
      }
      return;
    case "days":
      void refreshDayData(queryClient);
      break;
    case "keepalive":
    case "reconnect":
      break;
    default:
      event satisfies never;
  }
}

async function closeIterator(iterator: AsyncIterator<SyncEvent> | undefined) {
  try {
    await iterator?.return?.();
  } catch {
    // Expo may throw when the server has already closed the ReadableStream.
  }
}

export function useRealtimeSync({ foreground, userId }: RealtimeSyncOptions) {
  const queryClient = useQueryClient();
  const { orpc } = useStateConfig();
  const activityHandler = React.useRef<(() => void) | undefined>(undefined);
  const isForeground = React.useEffectEvent(
    () =>
      (foreground ?? canKeepRealtimeConnected()) ||
      // What waits for the connection waits for this hook to find it again.
      !onlineManager.isOnline()
  );

  React.useEffect(() => {
    if (!userId) {
      return;
    }

    let cancelled = false;
    let hasConnected = false;
    let reconnectAttempts = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let inactivityTimer: ReturnType<typeof setTimeout> | undefined;
    let backgroundDisconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let connection: AbortController | undefined;

    const disconnect = () => {
      clearTimeout(reconnectTimer);
      clearTimeout(inactivityTimer);
      connection?.abort();
    };

    const resetInactivityTimer = () => {
      clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(disconnect, INACTIVITY_TIMEOUT_MS);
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
        }
        return;
      }

      if (backgroundDisconnectTimer === undefined) {
        backgroundDisconnectTimer = setTimeout(() => {
          backgroundDisconnectTimer = undefined;
          if (!isForeground()) {
            disconnect();
          }
        }, BACKGROUND_DISCONNECT_DELAY_MS);
      }
    };

    const consumeIterator = async (
      iterator: AsyncIterator<SyncEvent>,
      signal: AbortSignal
    ) => {
      let firstEvent = true;

      while (true) {
        // oxlint-disable-next-line no-await-in-loop -- sequential async iterator
        const next = await iterator.next();
        signal.throwIfAborted();
        if (next.done) {
          return false;
        }

        reconnectAttempts = 0;
        // The server sends its first keepalive only after Redis subscribes.
        const catchUp = firstEvent && hasConnected;
        hasConnected = true;
        resetInactivityTimer();
        refreshSyncQueries(
          queryClient,
          catchUp ? { type: "catch-up" } : next.value
        );
        if (firstEvent) {
          void retryFailedQueries(queryClient);
        }
        firstEvent = false;

        if (next.value.type === "reconnect") {
          return true;
        }
      }
    };

    const stream = async () => {
      if (cancelled || connection || !isForeground()) {
        return;
      }

      connection = new AbortController();
      const { signal } = connection;
      const isWanted = () => !signal.aborted && isForeground();
      const streamId = uuidv7();
      // The host doesn't tell the server when a client leaves.
      signal.addEventListener("abort", () => {
        orpc.sync.close({ streamId }).catch(() => undefined);
      });
      let iterator: AsyncIterator<SyncEvent> | undefined;
      let reconnectRequested = false;
      resetInactivityTimer();
      try {
        iterator = await orpc.sync.events({ streamId }, { signal });
        if (isWanted()) {
          reconnectRequested = await consumeIterator(iterator, signal);
        }
      } catch {
        // A network can block the stream alone, so a small read tells whether
        // Kompose can be reached. Reads and writes wait until it can.
        if (!cancelled && isForeground()) {
          onlineManager.setOnline(
            await orpc.tags.list().then(() => true, isRefusal)
          );
        }
      }
      disconnect();
      await closeIterator(iterator);
      connection = undefined;
      scheduleReconnect(reconnectRequested);
    };
    const connect = () => {
      void stream();
    };

    connect();

    const realtimeWindow = getRealtimeWindow();
    const realtimeDocument = getRealtimeDocument();
    activityHandler.current = handleConnectionActivity;

    if (realtimeWindow && realtimeDocument) {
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
      // Nothing is left to find out, and signing in must not wait.
      onlineManager.setOnline(true);
      if (realtimeWindow && realtimeDocument) {
        realtimeWindow.removeEventListener?.("focus", handleConnectionActivity);
        realtimeWindow.removeEventListener?.("blur", handleConnectionActivity);
        realtimeDocument.removeEventListener?.(
          "visibilitychange",
          handleConnectionActivity
        );
        realtimeWindow.removeEventListener?.("pagehide", disconnect);
      }
    };
  }, [orpc, queryClient, userId]);

  React.useEffect(() => {
    if (foreground !== undefined) {
      activityHandler.current?.();
    }
  }, [foreground]);
}
